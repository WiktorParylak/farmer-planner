-- Farmer Planner Link
-- Tells the Farmer Planner app what a running game looks like, through three
-- small files of its own in modSettings/FS25_FarmerPlannerLink/savegame<N>/:
--   live.xml    the heartbeat: time, weather and the forecast, every 10 s
--   fields.xml  one row per owned field, only when something on them changed,
--               with stones, the cut share and Precision Farming's soil
--   data.xml    the game's crop list, input prices, yield factors, recipes and
--               the animal breeds, only when they changed
-- The console command fplDiagnostics writes what Precision Farming and the
-- farm's finances hold to the log, for the author (reads only).
--   animals.xml the farm's barns and herds and the births seen, its loose bales
--               and bunker silos (fermenting too), only when they changed
--   history.xml one entry per finished game day (money by category, balance,
--               loan, head count), kept across games for about two years
--
-- It stays out of the game's way:
--   * it only reads: no game function is replaced, no event is sent, nothing is
--     added to the savegame, and the field state it reads is its own copy
--   * one field per step, so a farm of any size never costs a whole frame
--   * nothing goes to disk while the game saves, and nothing unchanged at all
--   * a section that fails is logged once and named in live.xml; the rest goes on
--
-- A file can be read part-way through writing: the app skips one it can't parse
-- and keeps the last good one. Each file names the game session that wrote it,
-- so files left by an earlier game are never taken for this one.

FarmerPlannerLink = {}
local FPL = FarmerPlannerLink

FPL.FORMAT_VERSION = 3               -- keep the same as LIVE_LINK_FORMAT in live-link.js
FPL.modVersion = "3.0.0.0"
FPL.HEARTBEAT_MS = 10000
FPL.SWEEP_MS = 15000                 -- all owned fields, spread over this long
FPL.MIN_STEP_MS = 100                -- at most this often, however many fields
FPL.MAX_STEP_MS = 1000
FPL.SLOW_MS = 60000                  -- prices and recipes
FPL.SCALE_EVERY = 5                  -- yield factors, in rounds of SLOW_MS
FPL.SHARE_STEP = 20                  -- harvested share in 5 % steps: not every swath is news
FPL.ANIMALS_MS = 15000               -- barns and herds
FPL.MAX_BIRTHS = 50                  -- births kept in animals.xml
FPL.HISTORY_FORMAT = 1               -- keep the same as LIVE_HISTORY_FORMAT in live-link.js
FPL.HISTORY_PERIODS = 24             -- game months kept in history.xml

function FPL:loadMap(name)
    self.heartbeatTimer = FPL.HEARTBEAT_MS
    self.stepTimer = 0
    self.stepMs = FPL.MIN_STEP_MS
    self.slowTimer = FPL.SLOW_MS
    self.slowRound = 0
    self.counter = 0
    self.fieldsRev = 0
    self.dataRev = 0
    self.fieldsSig = nil
    self.dataSig = nil
    self.animalsTimer = 0
    self.animalsRev = 0
    self.animalsSig = nil
    self.herds = {}                  -- barn id -> the in-game month it was last read
    self.births = {}
    self.history = nil               -- finished days, read from history.xml on the first heartbeat
    self.today = nil                 -- the day under way, as last read
    self.headCount = nil
    self.scaleItems = nil
    self.sweep = nil
    self.dir = nil
    self.session = nil
    self.fieldState = nil
    self.stoneQuery = nil
    self.pfQuery = nil
    self.fruitQueries = {}
    self.errors = {}
    self.errorNames = {}
    addConsoleCommand("fplDiagnostics", "Farmer Planner Link: writes what Precision Farming and the farm's finances hold to the log (read only).", "consoleDiagnostics", self)
end

function FPL:deleteMap()
    removeConsoleCommand("fplDiagnostics")
    self.errors = nil                -- update does nothing until the next loadMap
    self.sweep = nil
    self.fieldState = nil
    self.stoneQuery = nil
    self.pfQuery = nil
    self.fruitQueries = nil
    self.scaleItems = nil
    self.herds = nil
    self.births = nil
    self.history = nil
    self.today = nil
end

function FPL:update(dt)
    local mission = g_currentMission
    if mission == nil or mission.missionInfo == nil or mission.environment == nil or self.errors == nil then
        return
    end
    -- The game's own save comes first.
    if g_inGameMenu ~= nil and g_inGameMenu.isSaving then
        return
    end
    if not mission.paused then
        self.stepTimer = self.stepTimer + dt
        if self.stepTimer >= self.stepMs then
            self.stepTimer = 0
            self:safe("fields", self.stepSweep, self)
        end
        self.slowTimer = self.slowTimer + dt
        if self.slowTimer >= FPL.SLOW_MS then
            self.slowTimer = 0
            self:safe("data", self.writeData, self)
        end
        self.animalsTimer = self.animalsTimer + dt
        if self.animalsTimer >= FPL.ANIMALS_MS then
            self.animalsTimer = 0
            self:safe("animals", self.writeAnimals, self)
        end
    end
    self.heartbeatTimer = self.heartbeatTimer + dt
    if self.heartbeatTimer >= FPL.HEARTBEAT_MS then
        self.heartbeatTimer = 0
        self:safe("live", self.writeLive, self)
        if not mission.paused then
            self:safe("history", self.trackHistory, self)
        end
    end
end

-- One failing section must not stop the rest; each error is logged once.
function FPL:safe(label, fn, ...)
    local ok, result = pcall(fn, ...)
    if not ok then
        if not self.errors[label] then
            self.errors[label] = true
            table.insert(self.errorNames, label)
            Logging.warning("FarmerPlannerLink: %s failed: %s", label, tostring(result))
        end
        return nil
    end
    return result
end

function FPL:getDirectory()
    if self.dir == nil then
        local index = g_currentMission.missionInfo.savegameIndex
        if index == nil then
            return nil
        end
        local base = getUserProfileAppPath() .. "modSettings/"
        createFolder(base)
        base = base .. "FS25_FarmerPlannerLink/"
        createFolder(base)
        local dir = base .. "savegame" .. tostring(index) .. "/"
        createFolder(dir)
        self.dir = dir
        self.session = tostring(getDate("%Y%m%d%H%M%S"))
    end
    return self.dir
end

function FPL:getFarmId()
    local farmId = g_currentMission:getFarmId()
    if farmId == nil or farmId == 0 then
        farmId = 1
    end
    return farmId
end

---------------------------------------------------------------------------
-- A file is first a list of values, so "has it changed" costs no disk work.

local function newDoc()
    return { items = {}, sig = {} }
end

local function put(doc, setter, key, value)
    if value == nil then
        return
    end
    table.insert(doc.items, { setter, key, value })
    if setter == "f" then
        table.insert(doc.sig, key .. "=" .. string.format("%.4f", value))
    else
        table.insert(doc.sig, key .. "=" .. tostring(value))
    end
end

local function append(doc, items)
    for _, item in ipairs(items) do
        put(doc, item[1], item[2], item[3])
    end
end

local function signature(doc)
    return table.concat(doc.sig, "|")
end

local function writeDoc(path, doc)
    local xmlFile = createXMLFile("farmerPlannerLink", path, "farmerPlannerLink")
    if xmlFile == nil or xmlFile == 0 then
        return false
    end
    for _, item in ipairs(doc.items) do
        local setter, key, value = item[1], item[2], item[3]
        if setter == "s" then
            setXMLString(xmlFile, key, value)
        elseif setter == "i" then
            setXMLInt(xmlFile, key, value)
        elseif setter == "f" then
            setXMLFloat(xmlFile, key, value)
        else
            setXMLBool(xmlFile, key, value)
        end
    end
    saveXMLFile(xmlFile)
    delete(xmlFile)
    return true
end

local ROOT = "farmerPlannerLink"

local function call(obj, method, ...)
    if obj == nil or type(obj[method]) ~= "function" then
        return nil
    end
    local ok, value = pcall(obj[method], obj, ...)
    if ok then
        return value
    end
    return nil
end

local function number(value)
    if type(value) == "number" then
        return value
    end
    return nil
end


---------------------------------------------------------------------------
-- live.xml

function FPL:writeLive()
    local dir = self:getDirectory()
    if dir == nil then
        return
    end
    self.counter = self.counter + 1
    local mission = g_currentMission
    local env = mission.environment
    local doc = newDoc()
    put(doc, "i", ROOT .. "#format", FPL.FORMAT_VERSION)
    put(doc, "s", ROOT .. "#modVersion", FPL.modVersion)
    put(doc, "s", ROOT .. "#session", self.session)
    put(doc, "i", ROOT .. "#counter", self.counter)
    put(doc, "i", ROOT .. "#fieldsRev", self.fieldsRev)
    put(doc, "i", ROOT .. "#dataRev", self.dataRev)
    put(doc, "i", ROOT .. "#animalsRev", self.animalsRev)
    put(doc, "i", ROOT .. "#savegameIndex", mission.missionInfo.savegameIndex or 0)
    put(doc, "i", ROOT .. "#farmId", self:getFarmId())
    put(doc, "s", ROOT .. "#mapTitle", tostring(mission.missionInfo.mapTitle or ""))
    put(doc, "b", ROOT .. "#isServer", mission:getIsServer() == true)
    if #self.errorNames > 0 then
        put(doc, "s", ROOT .. "#errors", table.concat(self.errorNames, ","))
    end

    local t = ROOT .. ".time"
    put(doc, "i", t .. "#monotonicDay", env.currentMonotonicDay or 0)
    put(doc, "i", t .. "#day", env.currentDay or 0)
    put(doc, "i", t .. "#period", env.currentPeriod or 0)
    put(doc, "i", t .. "#dayInPeriod", env.currentDayInPeriod or 0)
    put(doc, "i", t .. "#daysPerPeriod", env.daysPerPeriod or 0)
    put(doc, "f", t .. "#dayTime", env.dayTime or 0)
    put(doc, "f", t .. "#timeScale", mission.missionInfo.timeScale or 1)

    self:safe("weather", self.addWeather, self, doc)
    writeDoc(dir .. "live.xml", doc)
end

function FPL:addWeather(doc)
    local weather = g_currentMission.environment.weather
    if weather == nil then
        return
    end
    local k = ROOT .. ".weather"
    if weather.getCurrentTemperature ~= nil then
        put(doc, "f", k .. "#temperature", weather:getCurrentTemperature() or 0)
    end
    if weather.getIsRaining ~= nil then
        put(doc, "b", k .. "#isRaining", weather:getIsRaining() == true)
    end
    if weather.getGroundWetness ~= nil then
        put(doc, "f", k .. "#groundWetness", weather:getGroundWetness() or 0)
    end
    self:safe("forecast", self.addForecast, self, doc, weather)
end

-- The name of a weather object's type, as the save writes it (SUN, RAIN...).
local function weatherTypeName(object)
    if type(object) ~= "table" then
        return nil
    end
    local index = object.weatherType
    if type(index) == "string" then
        return index
    end
    if index ~= nil and g_weatherTypeManager ~= nil then
        local wt = call(g_weatherTypeManager, "getWeatherTypeByIndex", index)
        if type(wt) == "table" and wt.name ~= nil then
            return tostring(wt.name)
        end
    end
    if index ~= nil and type(WeatherType) == "table" then
        for name, value in pairs(WeatherType) do
            if value == index and type(name) == "string" then
                return name
            end
        end
    end
    return object.typeName
end

-- The forecast as environment.xml has it: type, start day, start (ms), length (ms).
function FPL:addForecast(doc, weather)
    local n = 0
    for _, item in ipairs(weather.forecastItems or {}) do
        local object = call(weather, "getWeatherObjectByIndex", item.season, item.objectIndex)
        local name = weatherTypeName(object)
        if name ~= nil and item.startDay ~= nil then
            local k = string.format("%s.forecast.instance(%d)", ROOT, n)
            n = n + 1
            put(doc, "s", k .. "#typeName", string.upper(tostring(name)))
            put(doc, "i", k .. "#startDay", item.startDay)
            put(doc, "f", k .. "#startDayTime", number(item.startDayTime) or 0)
            put(doc, "f", k .. "#duration", number(item.duration) or 0)
        end
    end
end

---------------------------------------------------------------------------
-- fields.xml: one field per step, the file once all have been read.

function FPL:stepSweep()
    if self.sweep == nil then
        self:beginSweep()
    end
    local sweep = self.sweep
    local field = sweep.fields[sweep.index]
    if field ~= nil then
        sweep.index = sweep.index + 1
        local row = self:safe("fieldRow", self.readField, self, field)
        table.insert(sweep.rows, row or { id = field:getId() })
    end
    if sweep.index > #sweep.fields then
        self.sweep = nil
        self:finishSweep(sweep)
    end
end

function FPL:beginSweep()
    local farmId = self:getFarmId()
    local fields = {}
    for _, field in ipairs(g_fieldManager:getFields()) do
        local farmland = field.farmland
        if field:getId() ~= nil and farmland ~= nil and g_farmlandManager:getFarmlandOwner(farmland.id) == farmId then
            table.insert(fields, field)
        end
    end
    self.sweep = { fields = fields, index = 1, rows = {} }
    self.stepMs = math.max(FPL.MIN_STEP_MS, math.min(FPL.MAX_STEP_MS, FPL.SWEEP_MS / math.max(#fields, 1)))
end

-- The field's state at one point, as the game's own fields.xml has it, on a
-- FieldState of our own: the field's cached one belongs to the game. The other
-- point is for a marker that happens to stand on a tramline, where nothing grows.
function FPL:sampleField(field)
    if self.fieldState == nil then
        self.fieldState = FieldState.new()
    end
    local state = self.fieldState
    local x, z = field:getIndicatorPosition()
    state:update(x, z)
    if not state.isValid or state.fruitTypeIndex == FruitType.UNKNOWN then
        local cx, cz = field:getCenterOfFieldWorldPosition()
        if cx ~= nil then
            state:update(cx, cz)
            if not state.isValid then
                state:update(x, z)
            end
        end
    end
    return state.isValid and state or nil
end

function FPL:readField(field)
    local row = { id = field:getId() }
    local state = self:sampleField(field)
    if state == nil then
        return row
    end
    local desc = g_fruitTypeManager:getFruitTypeByIndex(state.fruitTypeIndex)
    row.fruitType = desc ~= nil and desc.name or "UNKNOWN"
    row.growthState = state.growthState or 0
    row.weedState = state.weedState or 0
    row.groundType = FieldGroundType.getName(state.groundType) or ""
    row.sprayType = FieldSprayType.getName(state.sprayType) or ""
    row.sprayLevel = state.sprayLevel or 0
    row.limeLevel = state.limeLevel or 0
    row.plowLevel = state.plowLevel or 0
    row.rollerLevel = state.rollerLevel or 0
    row.stubbleShredLevel = state.stubbleShredLevel or 0
    row.stoneShare = self:safe("stones", self.readStoneShare, self, field)
    row.pf = self:safe("pfSoil", self.readPfSoil, self, field)
    if desc ~= nil then
        row.cutShare = self:safe("cutShare", self.readCutShare, self, field, desc, row.growthState)
    end
    return row
end

function FPL:finishSweep(sweep)
    local dir = self:getDirectory()
    if dir == nil then
        return
    end
    local doc = newDoc()
    put(doc, "i", ROOT .. "#farmId", self:getFarmId())
    for i, row in ipairs(sweep.rows) do
        local k = string.format("%s.field(%d)", ROOT, i - 1)
        put(doc, "i", k .. "#id", row.id)
        put(doc, "s", k .. "#fruitType", row.fruitType)
        put(doc, "i", k .. "#growthState", row.growthState)
        put(doc, "i", k .. "#weedState", row.weedState)
        put(doc, "s", k .. "#groundType", row.groundType)
        put(doc, "s", k .. "#sprayType", row.sprayType)
        put(doc, "i", k .. "#sprayLevel", row.sprayLevel)
        put(doc, "i", k .. "#limeLevel", row.limeLevel)
        put(doc, "i", k .. "#rollerLevel", row.rollerLevel)
        put(doc, "i", k .. "#plowLevel", row.plowLevel)
        put(doc, "i", k .. "#stubbleShredLevel", row.stubbleShredLevel)
        put(doc, "f", k .. "#stoneShare", row.stoneShare)
        put(doc, "f", k .. "#cutShare", row.cutShare)
        local pf = row.pf
        if pf ~= nil then
            put(doc, "s", k .. "#pfSoil", pf.soil)
            put(doc, "f", k .. "#pfHa", pf.ha)
            put(doc, "f", k .. "#pfSampled", pf.sampled)
            put(doc, "f", k .. "#pfPh", pf.ph)
            put(doc, "f", k .. "#pfPhOptimal", pf.phOptimal)
            put(doc, "f", k .. "#pfPhCoverage", pf.phCoverage)
            put(doc, "f", k .. "#pfLime", pf.lime)
            put(doc, "f", k .. "#pfN", pf.n)
            put(doc, "f", k .. "#pfNCoverage", pf.nCoverage)
        end
    end
    local sig = signature(doc)
    if sig == self.fieldsSig then
        return
    end
    self.fieldsRev = self.fieldsRev + 1
    put(doc, "s", ROOT .. "#session", self.session)
    put(doc, "i", ROOT .. "#rev", self.fieldsRev)
    if writeDoc(dir .. "fields.xml", doc) then
        self.fieldsSig = sig
        -- The app hears of it now, not at the next heartbeat.
        self.heartbeatTimer = FPL.HEARTBEAT_MS
    end
end

-- Share of the field still under stones (0..1), from the game's stone map.
-- Nil on a map without stones.
function FPL:readStoneShare(field)
    if self.stoneQuery == nil then
        self.stoneQuery = false
        local system = g_currentMission.stoneSystem
        if system ~= nil and system.getMapHasStones ~= nil and system:getMapHasStones() then
            local mapId, firstChannel, numChannels = system:getDensityMapData()
            local minValue, maxValue = system:getMinMaxValues()
            if mapId ~= nil and minValue ~= nil then
                local modifier = DensityMapModifier.new(mapId, firstChannel, numChannels, g_terrainNode)
                local filter = DensityMapFilter.new(modifier)
                filter:setValueCompareParams(DensityValueCompareType.BETWEEN, minValue, maxValue)
                self.stoneQuery = { modifier = modifier, filter = filter }
            end
        end
    end
    if not self.stoneQuery then
        return nil
    end
    local polygon = field:getDensityMapPolygon()
    if polygon == nil then
        return nil
    end
    polygon:applyToModifier(self.stoneQuery.modifier)
    local _, area, totalArea = self.stoneQuery.modifier:executeGet(self.stoneQuery.filter)
    if totalArea == nil or totalArea <= 0 then
        return nil
    end
    return area / totalArea
end

-- Precision Farming's maps, set up once per game (false: no Precision Farming).
-- Its maps are bit vector maps read like the stone map; the tables beside them
-- turn their values into pH and kg N/ha. Soil map value 0..3 = soilTypeIndex 1..4
-- (loamy sand, sandy loam, loam, silty clay), its cover channel = soil sampled.
local function realOf(values, fallbackBase, fallbackStep)
    local at = {}
    if type(values) == "table" then
        for _, entry in pairs(values) do
            if type(entry) == "table" and type(entry.value) == "number" and type(entry.realValue) == "number" then
                at[entry.value] = entry.realValue
            end
        end
    end
    local base = at[1] or fallbackBase
    local step = (at[1] ~= nil and at[2] ~= nil) and (at[2] - at[1]) or fallbackStep
    -- Map value 1.. is linear in both tables; 0 means no data.
    return function(state)
        return base + (state - 1) * step
    end
end

function FPL:getPfQuery()
    if self.pfQuery == nil then
        self.pfQuery = false
        local pf = (FS25_precisionFarming ~= nil and FS25_precisionFarming.g_precisionFarming) or g_precisionFarming
        local soil = type(pf) == "table" and pf.soilMap or nil
        if type(soil) == "table" and soil.bitVectorMap ~= nil and soil.typeFirstChannel ~= nil
                and soil.typeNumChannels ~= nil and soil.coverChannel ~= nil then
            local q = {}
            q.soil = DensityMapModifier.new(soil.bitVectorMap, soil.typeFirstChannel, soil.typeNumChannels, g_terrainNode)
            q.soilFilter = DensityMapFilter.new(q.soil)
            q.soilMask = DensityMapFilter.new(soil.bitVectorMap, soil.typeFirstChannel, soil.typeNumChannels)
            q.sampled = DensityMapFilter.new(soil.bitVectorMap, soil.coverChannel, 1)
            q.sampled:setValueCompareParams(DensityValueCompareType.BETWEEN, 1, 1)
            local size = number(g_currentMission.terrainSize)
            local px = number(soil.sizeX)
            q.pxHa = (size ~= nil and px ~= nil and px > 0) and (size / px) ^ 2 / 10000 or nil
            local ph = pf.pHMap
            if type(ph) == "table" and ph.bitVectorMap ~= nil and ph.firstChannel ~= nil and ph.numChannels ~= nil then
                q.ph = DensityMapModifier.new(ph.bitVectorMap, ph.firstChannel, ph.numChannels, g_terrainNode)
                q.phFilter = DensityMapFilter.new(q.ph)
                q.phMax = number(ph.maxValue) or 31
                q.phReal = realOf(ph.pHValues, 4.5, number(ph.pHValuePerState) or 0.125)
                -- The optimum per soil type, as a map value.
                q.phOptimal = {}
                if type(ph.valueTransformations) == "table" then
                    for _, tr in pairs(ph.valueTransformations) do
                        if type(tr) == "table" and number(tr.soilTypeIndex) ~= nil and number(tr.optimalValue) ~= nil then
                            q.phOptimal[tr.soilTypeIndex] = tr.optimalValue
                        end
                    end
                end
            end
            local n = pf.nitrogenMap
            if type(n) == "table" and n.bitVectorMap ~= nil and n.firstChannel ~= nil and n.numChannels ~= nil then
                q.n = DensityMapModifier.new(n.bitVectorMap, n.firstChannel, n.numChannels, g_terrainNode)
                q.nFilter = DensityMapFilter.new(q.n)
                q.nMax = number(n.maxValue) or 45
                q.nReal = realOf(n.nitrogenValues, 0, number(n.amountPerState) or 5)
            end
            self.pfQuery = q
        end
    end
    return self.pfQuery or nil
end

local function round(value, digits)
    local f = 10 ^ digits
    return math.floor(value * f + 0.5) / f
end

-- The field's soil as Precision Farming holds it now: each soil type's share,
-- the sampled share and, over the sampled part only (what the player can see),
-- the average pH, the optimum for the field's soils, the lime short of it (pH
-- steps × ha, as the app counts it from the save) and the average nitrogen.
-- Nil without Precision Farming.
function FPL:readPfSoil(field)
    local q = self:getPfQuery()
    if q == nil then
        return nil
    end
    local polygon = field:getDensityMapPolygon()
    if polygon == nil then
        return nil
    end
    local between = DensityValueCompareType.BETWEEN
    polygon:applyToModifier(q.soil)
    local counts, total = {}, 0
    for v = 0, 3 do
        q.soilFilter:setValueCompareParams(between, v, v)
        local _, area = q.soil:executeGet(q.soilFilter)
        counts[v + 1] = area or 0
        total = total + counts[v + 1]
    end
    if total <= 0 then
        return nil
    end
    q.soilFilter:setValueCompareParams(between, 0, 3)
    local _, sampled = q.soil:executeGet(q.soilFilter, q.sampled)
    sampled = sampled or 0
    local shares = {}
    for v = 1, 4 do
        shares[v] = string.format("%.3f", counts[v] / total)
    end
    -- The pixels the polygon touches cover a little more than the field: the
    -- game's own field area, spread over them, keeps the hectares (and the lime)
    -- the game's and the save reader's.
    local areaHa = number(call(field, "getAreaHa")) or number(field.areaHa)
    local pxHa = (areaHa ~= nil and areaHa > 0) and areaHa / total or q.pxHa or 0
    local res = { soil = table.concat(shares, ","), ha = round(total * pxHa, 3), sampled = round(sampled / total, 3) }
    if sampled <= 0 then
        return res
    end
    if q.ph ~= nil then
        polygon:applyToModifier(q.ph)
        q.phFilter:setValueCompareParams(between, 1, q.phMax)
        local sum, area = q.ph:executeGet(q.phFilter, q.sampled)
        if area ~= nil and area > 0 then
            res.ph = round(q.phReal(sum / area), 3)
            res.phCoverage = round(area / total, 3)
            local optimal, weight, short = 0, 0, 0
            for v = 0, 3 do
                local opt = q.phOptimal[v + 1]
                if opt ~= nil then
                    optimal = optimal + counts[v + 1] * q.phReal(opt)
                    weight = weight + counts[v + 1]
                    if opt > 1 and counts[v + 1] > 0 then
                        q.soilMask:setValueCompareParams(between, v, v)
                        q.phFilter:setValueCompareParams(between, 1, opt - 1)
                        local s, a = q.ph:executeGet(q.phFilter, q.sampled, q.soilMask)
                        if a ~= nil and a > 0 then
                            short = short + opt * a - s
                        end
                    end
                end
            end
            if weight > 0 then
                res.phOptimal = round(optimal / weight, 3)
                res.lime = round(short * pxHa, 3)
            end
        end
    end
    if q.n ~= nil then
        polygon:applyToModifier(q.n)
        q.nFilter:setValueCompareParams(between, 1, q.nMax)
        local sum, area = q.n:executeGet(q.nFilter, q.sampled)
        if area ~= nil and area > 0 then
            res.n = round(math.max(0, q.nReal(sum / area)), 1)
            res.nCoverage = round(area / total, 3)
        end
    end
    return res
end

function FPL:getFruitQuery(desc)
    local query = self.fruitQueries[desc.index]
    if query == nil then
        query = false
        if desc.terrainDataPlaneId ~= nil and desc.getIsCut ~= nil and desc.getIsHarvestReady ~= nil then
            local modifier = DensityMapModifier.new(desc.terrainDataPlaneId, desc.startStateChannel, desc.numStateChannels, g_terrainNode)
            local count = 1
            for _ = 1, desc.numStateChannels do
                count = count * 2
            end
            local cut, ready = {}, {}
            for value = 1, count - 1 do
                if desc:getIsCut(value) then
                    table.insert(cut, value)
                elseif desc:getIsHarvestReady(value) then
                    table.insert(ready, value)
                end
            end
            query = { modifier = modifier, filter = DensityMapFilter.new(modifier), cut = cut, ready = ready }
        end
        self.fruitQueries[desc.index] = query
    end
    return query
end

-- How much of a ripe or part-harvested field is cut (0..1): one point can't
-- tell, as a harvester goes over it long before the field is done. Only asked
-- for fields in that state, nil for the others.
function FPL:readCutShare(field, desc, growthState)
    if desc.getIsCut == nil or desc.getIsHarvestReady == nil then
        return nil
    end
    if not desc:getIsCut(growthState) and not desc:getIsHarvestReady(growthState) then
        return nil
    end
    local query = self:getFruitQuery(desc)
    local polygon = field:getDensityMapPolygon()
    if not query or polygon == nil then
        return nil
    end
    polygon:applyToModifier(query.modifier)
    local function areaOf(values)
        local sum = 0
        for _, value in ipairs(values) do
            query.filter:setValueCompareParams(DensityValueCompareType.EQUAL, value)
            local _, area = query.modifier:executeGet(query.filter)
            sum = sum + (area or 0)
        end
        return sum
    end
    local cut = areaOf(query.cut)
    local total = cut + areaOf(query.ready)
    if total <= 0 then
        return nil
    end
    return math.floor(cut / total * FPL.SHARE_STEP + 0.5) / FPL.SHARE_STEP
end

---------------------------------------------------------------------------
-- data.xml: what rarely changes.

function FPL:writeData()
    local dir = self:getDirectory()
    if dir == nil then
        return
    end
    if self.scaleItems == nil or self.slowRound % FPL.SCALE_EVERY == 0 then
        local scale = newDoc()
        if self:safe("harvestScale", self.addHarvestScale, self, scale) then
            self.scaleItems = scale.items
        end
    end
    self.slowRound = self.slowRound + 1

    local doc = newDoc()
    self:safe("crops", self.addCrops, self, doc)
    self:safe("prices", self.addPrices, self, doc)
    append(doc, self.scaleItems or {})
    self:safe("productions", self.addProductions, self, doc)
    self:safe("animalTypes", self.addAnimalTypes, self, doc)

    local sig = signature(doc)
    if sig == self.dataSig then
        return
    end
    self.dataRev = self.dataRev + 1
    put(doc, "s", ROOT .. "#session", self.session)
    put(doc, "i", ROOT .. "#rev", self.dataRev)
    if writeDoc(dir .. "data.xml", doc) then
        self.dataSig = sig
        self.heartbeatTimer = FPL.HEARTBEAT_MS
    end
end

-- What the game charges per litre when you buy a fill type, with the economic
-- difficulty applied. Only the fill types the app prices (keep this list the
-- same as LIVE_LINK_INPUT_FILLTYPES in live-link.js): asking about every fill
-- type stopped at the first one the game has no price for, and then nothing
-- was reported at all.
local PRICE_FILLTYPES = {
    "SEEDS", "FERTILIZER", "LIQUIDFERTILIZER", "LIME", "HERBICIDE", "MANURE", "LIQUIDMANURE",
    "DIGESTATE", "DIESEL", "DEF", "SILAGE_ADDITIVE", "MINERAL_FEED", "ROADSALT"
}

local function getBuyPrice(economy, fillTypeIndex)
    local function ask(method, ...)
        if economy[method] == nil then
            return nil
        end
        local ok, price = pcall(economy[method], economy, ...)
        if ok and type(price) == "number" and price > 0 then
            return price
        end
        return nil
    end
    return ask("getCostPerLiter", fillTypeIndex, true) or ask("getPricePerLiter", fillTypeIndex)
end

function FPL:addPrices(doc)
    local economy = g_currentMission.economyManager
    if economy == nil then
        return
    end
    local i = 0
    for _, name in ipairs(PRICE_FILLTYPES) do
        local index = g_fillTypeManager:getFillTypeIndexByName(name)
        local price = index ~= nil and getBuyPrice(economy, index) or nil
        if price ~= nil then
            local k = string.format("%s.prices.fillType(%d)", ROOT, i)
            put(doc, "s", k .. "#name", name)
            put(doc, "f", k .. "#pricePerLiter", price)
            i = i + 1
        end
    end
end

-- The game's yield multiplier, measured for each fruit: all factors at 1, then
-- one factor at a time lowered. The app turns a field's levels into factors
-- and combines them with these numbers.
local HARVEST_PROBES = {
    { "full",    1,   1, 1, 1, 1, 1 },
    { "spray0",  0,   1, 1, 1, 1, 1 },
    { "spray05", 0.5, 1, 1, 1, 1, 1 },
    { "plow0",   1,   0, 1, 1, 1, 1 },
    { "lime0",   1,   1, 0, 1, 1, 1 },
    { "weed0",   1,   1, 1, 0, 1, 1 },
    { "stubble0", 1,  1, 1, 1, 0, 1 },
    { "roller0", 1,   1, 1, 1, 1, 0 }
}

function FPL:addHarvestScale(doc)
    local mission = g_currentMission
    if mission.getHarvestScaleMultiplier == nil then
        return false
    end
    for i, fruitType in ipairs(g_fruitTypeManager:getFruitTypes()) do
        local k = string.format("%s.harvestScale.fruit(%d)", ROOT, i - 1)
        put(doc, "s", k .. "#name", fruitType.name)
        for _, probe in ipairs(HARVEST_PROBES) do
            put(doc, "f", k .. "#" .. probe[1], mission:getHarvestScaleMultiplier(fruitType.index, probe[2], probe[3], probe[4], probe[5], probe[6], probe[7], 0))
        end
    end
    return true
end

-- Recipes of the farm's production points, including the base game ones the
-- app cannot read (they live in the game's packed data).
function FPL:addProductions(doc)
    local manager = g_currentMission.productionChainManager
    if manager == nil or manager.getProductionPointsForFarmId == nil then
        return
    end
    local fillName = function(index)
        return tostring(g_fillTypeManager:getFillTypeNameByIndex(index) or "")
    end
    for i, point in ipairs(manager:getProductionPointsForFarmId(self:getFarmId())) do
        local placeable = point.owningPlaceable
        local k = string.format("%s.productions.production(%d)", ROOT, i - 1)
        if placeable ~= nil then
            put(doc, "s", k .. "#filename", tostring(placeable.configFileName or ""))
            if placeable.getName ~= nil then
                put(doc, "s", k .. "#name", tostring(placeable:getName() or ""))
            end
        end
        for j, production in ipairs(point.productions or {}) do
            local rk = string.format("%s.recipe(%d)", k, j - 1)
            put(doc, "s", rk .. "#id", tostring(production.id or ""))
            put(doc, "f", rk .. "#cyclesPerMonth", production.cyclesPerMonth or 0)
            for n, input in ipairs(production.inputs or {}) do
                local ik = string.format("%s.input(%d)", rk, n - 1)
                put(doc, "s", ik .. "#fillType", fillName(input.type))
                put(doc, "f", ik .. "#amount", input.amount or 0)
            end
            for n, output in ipairs(production.outputs or {}) do
                local ok = string.format("%s.output(%d)", rk, n - 1)
                put(doc, "s", ok .. "#fillType", fillName(output.type))
                put(doc, "f", ok .. "#amount", output.amount or 0)
            end
        end
    end
end

---------------------------------------------------------------------------
-- Animals. data.xml gets the breeds as the game has them after every mod has
-- loaded (prices with the economy's multiplier, the ages the dealer sells,
-- EnhancedAnimalSystem's offspring table); animals.xml the farm's barns and
-- herds, and a log of the births seen between two reads (the young per mother
-- of this game with these mods, which no file says).

local function curveAt(curve, age)
    if type(curve) ~= "table" or type(curve.get) ~= "function" then
        return nil
    end
    local ok, value = pcall(curve.get, curve, age)
    if ok then
        return number(value)
    end
    return nil
end

-- The crops of the running game: the map's list as the game loaded it (DLC
-- maps too, whose files the app can't read), with each crop's title in the
-- game's language and the growth states the app needs to tell a mown meadow
-- from a growing one.
function FPL:addCrops(doc)
    local root = ROOT .. ".crops"
    if type(g_languageShort) == "string" then
        put(doc, "s", root .. "#lang", g_languageShort)
    end
    for i, desc in ipairs(g_fruitTypeManager:getFruitTypes()) do
        local k = string.format("%s.crop(%d)", root, i - 1)
        put(doc, "s", k .. "#name", tostring(desc.name or ""))
        local fillType = desc.fillType
        if type(fillType) == "table" then
            put(doc, "s", k .. "#fillType", tostring(fillType.name or ""))
            if type(fillType.title) == "string" then
                put(doc, "s", k .. "#title", fillType.title)
            end
        end
        put(doc, "b", k .. "#allowsSeeding", desc.allowsSeeding ~= false)
        put(doc, "i", k .. "#numGrowthStates", number(desc.numGrowthStates))
        put(doc, "i", k .. "#minHarvest", number(desc.minHarvestingGrowthState))
        put(doc, "i", k .. "#maxHarvest", number(desc.maxHarvestingGrowthState))
        put(doc, "i", k .. "#cutState", number(desc.cutState))
        put(doc, "b", k .. "#regrows", desc.regrows == true)
        if desc.regrows == true then
            put(doc, "i", k .. "#firstRegrowthState", number(desc.firstRegrowthState))
        end
        if desc.hasWindrow == true and type(desc.windrowName) == "string" then
            put(doc, "s", k .. "#windrow", desc.windrowName)
        end
    end
end

-- Ages (months) the price curves are read at: every month while animals
-- grow, then further apart.
local PRICE_AGES = { 0, 1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 18, 21, 24, 30, 36, 42, 48, 60, 72, 84, 96, 120, 144, 180 }

function FPL:addAnimalTypes(doc)
    local system = g_currentMission.animalSystem
    if system == nil or type(system.subTypes) ~= "table" then
        return
    end
    local root = ROOT .. ".animals"
    if EconomyManager ~= nil and type(EconomyManager.getPriceMultiplier) == "function" then
        local ok, value = pcall(EconomyManager.getPriceMultiplier)
        if ok then
            put(doc, "f", root .. "#priceMultiplier", number(value))
        end
    end
    for i, subType in ipairs(system.subTypes) do
        local k = string.format("%s.subType(%d)", root, i - 1)
        put(doc, "s", k .. "#name", tostring(subType.name or ""))
        local animalType = call(system, "getTypeByIndex", subType.typeIndex)
        if animalType ~= nil then
            put(doc, "s", k .. "#type", tostring(animalType.name or ""))
            put(doc, "f", k .. "#inseminationCost", number(animalType.inseminationCost))
            put(doc, "i", k .. "#maxAge", number(animalType.maxAge))
            put(doc, "f", k .. "#maxAgeDiePercentage", number(animalType.maxAgeDiePercentage))
        end
        put(doc, "b", k .. "#supportsReproduction", subType.supportsReproduction == true)
        put(doc, "f", k .. "#reproductionMinAgeMonth", number(subType.reproductionMinAgeMonth))
        put(doc, "f", k .. "#reproductionDurationMonth", number(subType.reproductionDurationMonth))
        put(doc, "f", k .. "#reproductionMinHealth", number(subType.reproductionMinHealth))
        if type(subType.malePart) == "string" then
            put(doc, "s", k .. "#malePart", subType.malePart)
        end
        local n = 0
        local ages, seen = {}, {}
        for _, visual in ipairs(subType.visuals or {}) do
            if number(visual.minAge) ~= nil and visual.canBeBought ~= false then
                put(doc, "i", string.format("%s.buyAge(%d)#age", k, n), visual.minAge)
                n = n + 1
                -- The dealer's ages are read exactly, not between two samples.
                if not seen[visual.minAge] then
                    seen[visual.minAge] = true
                    table.insert(ages, visual.minAge)
                end
            end
        end
        for _, age in ipairs(PRICE_AGES) do
            if not seen[age] then
                seen[age] = true
                table.insert(ages, age)
            end
        end
        table.sort(ages)
        n = 0
        for _, age in ipairs(ages) do
            local buy, sell = curveAt(subType.buyPrice, age), curveAt(subType.sellPrice, age)
            if buy ~= nil or sell ~= nil then
                local pk = string.format("%s.price(%d)", k, n)
                put(doc, "i", pk .. "#age", age)
                put(doc, "f", pk .. "#buy", buy)
                put(doc, "f", pk .. "#sell", sell)
                put(doc, "f", pk .. "#transport", curveAt(subType.transportPrice, age))
                n = n + 1
            end
        end
        -- EnhancedAnimalSystem draws the young from this list (one entry per percent).
        if type(subType.repoductionProbabilitiesMap) == "table" then
            local counts, order = {}, {}
            for _, young in ipairs(subType.repoductionProbabilitiesMap) do
                if counts[young] == nil then
                    counts[young] = 0
                    table.insert(order, young)
                end
                counts[young] = counts[young] + 1
            end
            table.sort(order)
            for j, young in ipairs(order) do
                local ok = string.format("%s.offspring(%d)", k, j - 1)
                put(doc, "i", ok .. "#n", young)
                put(doc, "i", ok .. "#p", counts[young])
            end
        end
    end
end

-- The farm's barns with animals.
function FPL:getHusbandries()
    local farmId = self:getFarmId()
    local mission = g_currentMission
    local sources = {}
    if mission.husbandrySystem ~= nil then
        table.insert(sources, call(mission.husbandrySystem, "getPlaceablesByFarm", farmId) or mission.husbandrySystem.placeables)
    end
    if mission.placeableSystem ~= nil then
        table.insert(sources, mission.placeableSystem.placeables)
    end
    local list, seen = {}, {}
    for _, source in ipairs(sources) do
        for _, placeable in pairs(source or {}) do
            if type(placeable) == "table" and not seen[placeable] and placeable.spec_husbandryAnimals ~= nil
                and call(placeable, "getOwnerFarmId") == farmId then
                seen[placeable] = true
                table.insert(list, placeable)
            end
        end
    end
    return list
end

function FPL:readBarn(placeable)
    local spec = placeable.spec_husbandryAnimals
    local husbandry = placeable.spec_husbandry
    local system = g_currentMission.animalSystem
    local row = {
        id = tostring(placeable.uniqueId or call(placeable, "getUniqueId") or ""),
        filename = tostring(placeable.configFileName or ""),
        name = call(placeable, "getName"),
        numAnimals = number(call(placeable, "getNumOfAnimals")),
        maxNumAnimals = number(call(placeable, "getMaxNumOfAnimals")),
        productivity = number(call(placeable, "getGlobalProductionFactor")) or (husbandry ~= nil and number(husbandry.globalProductionFactor)) or nil,
        dailyUpkeep = number(call(placeable, "getDailyUpkeep")),
        automaticInsemination = spec.automaticInsemination,
        clusters = {}
    }
    -- The species the barn takes: an empty barn has no animals to tell it by.
    local typeIndex = spec.animalTypeIndex or call(placeable, "getAnimalTypeIndex")
    local animalType = system ~= nil and typeIndex ~= nil and call(system, "getTypeByIndex", typeIndex) or nil
    if animalType ~= nil and animalType.name ~= nil then
        row.animalType = tostring(animalType.name)
    end
    local clusters = spec.clusterSystem ~= nil and call(spec.clusterSystem, "getClusters") or {}
    for _, cluster in ipairs(clusters) do
        local index = cluster.subTypeIndex or call(cluster, "getSubTypeIndex")
        local subType = system ~= nil and index ~= nil and call(system, "getSubTypeByIndex", index) or nil
        if subType ~= nil and (cluster.numAnimals or 0) > 0 then
            table.insert(row.clusters, {
                subType = tostring(subType.name or ""),
                malePart = subType.malePart,
                numAnimals = cluster.numAnimals,
                age = number(cluster.age) or 0,
                health = number(cluster.health) ~= nil and math.floor(cluster.health + 0.5) or nil,
                reproduction = number(cluster.reproduction) ~= nil and math.floor(cluster.reproduction + 0.5) or nil,
                monthsSinceLastBirth = number(cluster.monthsSinceLastBirth),
                hadABirth = cluster.hadABirth,
                isInseminated = cluster.isInseminated,
                sellPrice = number(call(cluster, "getSellPrice"))
            })
        end
    end
    return row
end

-- The in-game month since the game began: periods never repeat.
function FPL:getMonotonicPeriod()
    local env = g_currentMission.environment
    local days = math.max(env.daysPerPeriod or 1, 1)
    return math.floor(((env.currentMonotonicDay or 1) - 1) / days)
end

-- A new month since the barn was last read: mothers that just gave birth
-- (months since the last birth back at 0) and the herds of age 0 of their
-- breed (and of its male breed, EnhancedAnimalSystem) make one birth event.
-- A full barn takes no young in the base game: the event says so (capped).
function FPL:findBirths(row, period)
    local mothers, young, males = {}, {}, {}
    for _, c in ipairs(row.clusters) do
        if c.age == 0 then
            young[c.subType] = (young[c.subType] or 0) + c.numAnimals
        elseif c.hadABirth == true and c.monthsSinceLastBirth == 0 then
            mothers[c.subType] = (mothers[c.subType] or 0) + c.numAnimals
            if type(c.malePart) == "string" and c.malePart ~= c.subType then
                males[c.subType] = c.malePart
            end
        end
    end
    local capped = row.maxNumAnimals ~= nil and row.numAnimals ~= nil and row.numAnimals >= row.maxNumAnimals
    local names = {}
    for subType in pairs(mothers) do
        table.insert(names, subType)
    end
    table.sort(names)
    for _, subType in ipairs(names) do
        local count = (young[subType] or 0) + (males[subType] ~= nil and (young[males[subType]] or 0) or 0)
        table.insert(self.births, { barn = row.id, subType = subType, mothers = mothers[subType], young = count, period = period, capped = capped })
    end
    while #self.births > FPL.MAX_BIRTHS do
        table.remove(self.births, 1)
    end
end

function FPL:writeAnimals()
    local dir = self:getDirectory()
    if dir == nil or g_currentMission.animalSystem == nil then
        return
    end
    local period = self:getMonotonicPeriod()
    local rows = {}
    for _, placeable in ipairs(self:getHusbandries()) do
        local row = self:safe("barn", self.readBarn, self, placeable)
        if row ~= nil and row.id ~= "" then
            local before = self.herds[row.id]
            if before ~= nil and before < period then
                self:findBirths(row, period)
            end
            self.herds[row.id] = period
            table.insert(rows, row)
        end
    end

    local doc = newDoc()
    put(doc, "i", ROOT .. "#farmId", self:getFarmId())
    for i, row in ipairs(rows) do
        local k = string.format("%s.barn(%d)", ROOT, i - 1)
        put(doc, "s", k .. "#id", row.id)
        put(doc, "s", k .. "#filename", row.filename)
        if row.name ~= nil then
            put(doc, "s", k .. "#name", tostring(row.name))
        end
        if row.animalType ~= nil then
            put(doc, "s", k .. "#animalType", row.animalType)
        end
        put(doc, "i", k .. "#numAnimals", row.numAnimals)
        put(doc, "i", k .. "#maxNumAnimals", row.maxNumAnimals)
        put(doc, "f", k .. "#productivity", row.productivity)
        put(doc, "f", k .. "#dailyUpkeep", row.dailyUpkeep)
        if row.automaticInsemination ~= nil then
            put(doc, "b", k .. "#automaticInsemination", row.automaticInsemination == true)
        end
        for j, c in ipairs(row.clusters) do
            local ck = string.format("%s.animal(%d)", k, j - 1)
            put(doc, "s", ck .. "#subType", c.subType)
            put(doc, "i", ck .. "#numAnimals", c.numAnimals)
            put(doc, "i", ck .. "#age", c.age)
            put(doc, "i", ck .. "#health", c.health)
            put(doc, "i", ck .. "#reproduction", c.reproduction)
            put(doc, "i", ck .. "#monthsSinceLastBirth", c.monthsSinceLastBirth)
            if c.hadABirth ~= nil then
                put(doc, "b", ck .. "#hadABirth", c.hadABirth == true)
            end
            if c.isInseminated ~= nil then
                put(doc, "b", ck .. "#isInseminated", c.isInseminated == true)
            end
            put(doc, "f", ck .. "#sellPrice", c.sellPrice)
        end
    end
    for i, birth in ipairs(self.births) do
        local k = string.format("%s.births.birth(%d)", ROOT, i - 1)
        put(doc, "s", k .. "#barn", birth.barn)
        put(doc, "s", k .. "#subType", birth.subType)
        put(doc, "i", k .. "#mothers", birth.mothers)
        put(doc, "i", k .. "#young", birth.young)
        put(doc, "i", k .. "#period", birth.period)
        put(doc, "b", k .. "#capped", birth.capped == true)
    end
    self:safe("storage", self.addStorage, self, doc)
    local heads = 0
    for _, row in ipairs(rows) do
        heads = heads + (row.numAnimals or 0)
    end
    self.headCount = heads
    local sig = signature(doc)
    if sig == self.animalsSig then
        return
    end
    self.animalsRev = self.animalsRev + 1
    put(doc, "s", ROOT .. "#session", self.session)
    put(doc, "i", ROOT .. "#rev", self.animalsRev)
    if writeDoc(dir .. "animals.xml", doc) then
        self.animalsSig = sig
        self.heartbeatTimer = FPL.HEARTBEAT_MS
    end
end

---------------------------------------------------------------------------
-- Loose bales and bunker silos of the farm, as they stand now. Bales in sheds
-- come from the save: the shed's own list is not read.

local function fillTypeName(index)
    if type(index) == "string" then
        return index
    end
    if index == nil or g_fillTypeManager == nil then
        return nil
    end
    return call(g_fillTypeManager, "getFillTypeNameByIndex", index)
end

local function fraction(value)
    local v = number(value)
    if v == nil then
        return nil
    end
    if v > 1 then
        v = v / 100
    end
    return math.max(0, math.min(1, v))
end

function FPL:addStorage(doc)
    local farmId = self:getFarmId()
    local mission = g_currentMission
    -- Bales by fill type, wrapped or not: count, litres, fermenting and how far.
    local groups, order = {}, {}
    local items = mission.itemSystem ~= nil and mission.itemSystem.itemsToSave or {}
    for _, entry in pairs(items) do
        local bale = type(entry) == "table" and (entry.item or entry) or nil
        if type(bale) == "table" and bale.fillLevel ~= nil and call(bale, "getOwnerFarmId") == farmId then
            local name = fillTypeName(bale.fillType)
            local litres = number(bale.fillLevel) or 0
            if name ~= nil and litres > 0 then
                local wrapped = (number(bale.wrappingState) or 0) >= 0.99
                local key = name .. (wrapped and "|w" or "|")
                local g = groups[key]
                if g == nil then
                    g = { fillType = name, wrapped = wrapped, count = 0, litres = 0, fermenting = 0, progress = 0 }
                    groups[key] = g
                    table.insert(order, key)
                end
                g.count = g.count + 1
                g.litres = g.litres + litres
                if bale.isFermenting == true then
                    g.fermenting = g.fermenting + 1
                    g.progress = g.progress + (fraction(bale.fermentingPercentage) or 0)
                end
            end
        end
    end
    table.sort(order)
    for i, key in ipairs(order) do
        local g = groups[key]
        local k = string.format("%s.storage.bales(%d)", ROOT, i - 1)
        put(doc, "s", k .. "#fillType", g.fillType)
        put(doc, "b", k .. "#wrapped", g.wrapped)
        put(doc, "i", k .. "#count", g.count)
        put(doc, "i", k .. "#litres", math.floor(g.litres + 0.5))
        if g.fermenting > 0 then
            put(doc, "i", k .. "#fermenting", g.fermenting)
            put(doc, "i", k .. "#fermentingPct", math.floor(g.progress / g.fermenting * 100))
        end
    end
    -- Bunker silos: state (0 filling, 1 covered, 2 fermented, 3 opened), what is in them.
    local n = 0
    local placeables = mission.placeableSystem ~= nil and mission.placeableSystem.placeables or {}
    for _, placeable in pairs(placeables) do
        local spec = type(placeable) == "table" and placeable.spec_bunkerSilo or nil
        local silo = spec ~= nil and spec.bunkerSilo or nil
        if silo ~= nil and call(placeable, "getOwnerFarmId") == farmId then
            local state = number(silo.state) or 0
            local k = string.format("%s.storage.bunker(%d)", ROOT, n)
            n = n + 1
            put(doc, "s", k .. "#id", tostring(call(placeable, "getUniqueId") or placeable.uniqueId or ""))
            put(doc, "i", k .. "#state", state)
            put(doc, "s", k .. "#fillType", fillTypeName(state >= 2 and silo.outputFillType or silo.inputFillType))
            put(doc, "i", k .. "#litres", math.floor((number(silo.fillLevel) or 0) + 0.5))
            if state == 1 then
                local pct = fraction(silo.fermentingPercent)
                if pct ~= nil then
                    put(doc, "i", k .. "#fermentingPct", math.floor(pct * 100))
                end
            end
            local compacted = fraction(silo.compactedPercent)
            if compacted ~= nil then
                put(doc, "i", k .. "#compactedPct", math.floor(compacted * 100))
            end
        end
    end
end

---------------------------------------------------------------------------
-- history.xml: the game's Finances screen keeps only the last few days, and a
-- save only what it had then. Each heartbeat reads the day under way; once the
-- game day moves on, the last reading of the old day is filed. The app takes a
-- day in only when the game's own save has got past it.

-- The day under way: money by category so far, balance, loan, head count.
function FPL:readToday()
    local env = g_currentMission.environment
    local farm = g_farmManager:getFarmById(self:getFarmId())
    if farm == nil then
        return nil
    end
    local day = { day = env.currentDay or 0, stats = {} }
    day.balance = number(call(farm, "getBalance")) or number(farm.money)
    day.loan = number(farm.loan)
    day.animals = self.headCount
    local finances = farm.stats ~= nil and farm.stats.finances or nil
    local names = FinanceStats ~= nil and FinanceStats.statNames or nil
    if type(finances) == "table" and type(names) == "table" then
        for _, name in ipairs(names) do
            local v = number(finances[name])
            if v ~= nil and math.abs(v) >= 0.5 then
                table.insert(day.stats, { name = name, value = math.floor(v + 0.5) })
            end
        end
    else
        day.noStats = true
    end
    return day
end

-- Days filed by earlier games of this save. Days from the current one on did
-- not happen in this game (an older save was loaded), so they go.
function FPL:loadHistory(path, currentDay)
    local days = {}
    if fileExists == nil or not fileExists(path) then
        return days
    end
    local xmlFile = loadXMLFile("farmerPlannerLinkHistory", path)
    if xmlFile == nil or xmlFile == 0 then
        return days
    end
    if getXMLInt(xmlFile, ROOT .. "#format") == FPL.HISTORY_FORMAT then
        local i = 0
        while true do
            local k = string.format("%s.day(%d)", ROOT, i)
            local d = getXMLInt(xmlFile, k .. "#day")
            if d == nil then
                break
            end
            if d < currentDay then
                local day = { day = d, stats = {}, balance = getXMLFloat(xmlFile, k .. "#balance"),
                    loan = getXMLFloat(xmlFile, k .. "#loan"), animals = getXMLInt(xmlFile, k .. "#animals"),
                    daysPerPeriod = getXMLInt(xmlFile, k .. "#daysPerPeriod") }
                local j = 0
                while true do
                    local sk = string.format("%s.stat(%d)", k, j)
                    local name = getXMLString(xmlFile, sk .. "#name")
                    if name == nil then
                        break
                    end
                    table.insert(day.stats, { name = name, value = getXMLInt(xmlFile, sk .. "#value") or 0 })
                    j = j + 1
                end
                table.insert(days, day)
            end
            i = i + 1
        end
    end
    delete(xmlFile)
    return days
end

function FPL:trackHistory()
    local dir = self:getDirectory()
    if dir == nil then
        return
    end
    local env = g_currentMission.environment
    local current = env.currentDay or 0
    if self.history == nil then
        self.history = self:loadHistory(dir .. "history.xml", current)
    end
    local today = self.today
    if today ~= nil and current > today.day then
        today.daysPerPeriod = env.daysPerPeriod or 1
        table.insert(self.history, today)
        local keep = FPL.HISTORY_PERIODS * math.max(env.daysPerPeriod or 1, 1)
        while #self.history > 0 and self.history[1].day <= current - keep do
            table.remove(self.history, 1)
        end
        self:writeHistory(dir .. "history.xml")
    end
    self.today = self:readToday()
end

function FPL:writeHistory(path)
    local doc = newDoc()
    put(doc, "i", ROOT .. "#format", FPL.HISTORY_FORMAT)
    put(doc, "s", ROOT .. "#session", self.session)
    put(doc, "i", ROOT .. "#farmId", self:getFarmId())
    put(doc, "s", ROOT .. "#mapTitle", tostring(g_currentMission.missionInfo.mapTitle or ""))
    for i, day in ipairs(self.history) do
        local k = string.format("%s.day(%d)", ROOT, i - 1)
        put(doc, "i", k .. "#day", day.day)
        put(doc, "i", k .. "#daysPerPeriod", day.daysPerPeriod)
        put(doc, "f", k .. "#balance", day.balance)
        put(doc, "f", k .. "#loan", day.loan)
        put(doc, "i", k .. "#animals", day.animals)
        if day.noStats then
            put(doc, "b", k .. "#noStats", true)
        end
        for j, stat in ipairs(day.stats) do
            local sk = string.format("%s.stat(%d)", k, j - 1)
            put(doc, "s", sk .. "#name", stat.name)
            put(doc, "i", sk .. "#value", stat.value)
        end
    end
    writeDoc(path, doc)
end

---------------------------------------------------------------------------
-- fplDiagnostics (console): what the app has no confirmed way to read yet,
-- written to log.txt for the author: Precision Farming's maps (pH, nitrogen,
-- soil, samples), the tables that turn their values into pH and kg N/ha, a
-- test read of one field, and the farm's finance statistics. Reads only: of
-- the methods, only get…AtWorldPos ones are called, each under pcall, and
-- the field is read with executeGet, as the stone share is.

local DIAG_LINE_KEYS = 12

local function diagPrint(fmt, ...)
    print("[FarmerPlannerLink] " .. string.format(fmt, ...))
end

local function diagValue(value)
    local kind = type(value)
    if kind == "number" or kind == "boolean" then
        return tostring(value)
    elseif kind == "string" then
        return '"' .. string.sub(value, 1, 40) .. '"'
    end
    return kind
end

local function diagList(label, list)
    table.sort(list)
    if #list == 0 then
        diagPrint("%s: (none)", label)
    end
    for i = 1, #list, DIAG_LINE_KEYS do
        local part = {}
        for j = i, math.min(i + DIAG_LINE_KEYS - 1, #list) do
            table.insert(part, list[j])
        end
        diagPrint("%s: %s", label, table.concat(part, ", "))
    end
end

-- The methods a table gets from its class chain (Class() puts them in __index).
local function diagMethods(t)
    local methods, seen = {}, {}
    local mt = getmetatable(t)
    for _ = 1, 8 do
        if mt == nil or type(rawget(mt, "__index")) ~= "table" then
            break
        end
        local index = rawget(mt, "__index")
        for key, value in pairs(index) do
            if type(value) == "function" and not seen[key] then
                seen[key] = true
                table.insert(methods, tostring(key))
            end
        end
        mt = getmetatable(index)
    end
    return methods
end

-- A table's own fields (name=value or name:type) and its methods.
local function diagDescribe(label, t)
    if type(t) ~= "table" then
        diagPrint("%s = %s", label, diagValue(t))
        return
    end
    local fields = {}
    for key, value in pairs(t) do
        table.insert(fields, tostring(key) .. "=" .. diagValue(value))
    end
    diagList(label .. " fields", fields)
    diagList(label .. " methods", diagMethods(t))
end

-- What the table's metatable chain looks like, to see why no methods were found.
local function diagClassInfo(label, t)
    local parts = {}
    local mt = getmetatable(t)
    for _ = 1, 8 do
        if mt == nil then
            break
        end
        local index = type(mt) == "table" and rawget(mt, "__index") or nil
        local count = 0
        if type(index) == "table" then
            for _ in pairs(index) do
                count = count + 1
            end
        end
        table.insert(parts, type(mt) .. "/__index=" .. type(index) .. "(" .. count .. ")")
        if type(index) ~= "table" then
            break
        end
        mt = getmetatable(index)
    end
    diagPrint("%s class chain: %s", label, #parts > 0 and table.concat(parts, " > ") or "(no metatable)")
end

-- A table's contents, nested tables up to the given depth, at most 200 entries.
local function diagDump(label, t, depth)
    if type(t) ~= "table" then
        diagPrint("%s = %s", label, diagValue(t))
        return
    end
    local entries, nested = {}, {}
    local count = 0
    for key, value in pairs(t) do
        count = count + 1
        if count > 200 then
            table.insert(entries, "…")
            break
        end
        if type(value) == "table" and depth > 0 then
            table.insert(nested, { key = tostring(key), value = value })
        else
            table.insert(entries, tostring(key) .. "=" .. diagValue(value))
        end
    end
    if #entries > 0 or #nested == 0 then
        diagList(label, entries)
    end
    table.sort(nested, function(a, b) return a.key < b.key end)
    for _, item in ipairs(nested) do
        diagDump(label .. "." .. item.key, item.value, depth - 1)
    end
end

-- Calls the table's get…AtWorldPos methods and own functions at one point and logs what they return.
local function diagReadAt(label, t, x, z)
    local names = diagMethods(t)
    for key, value in pairs(t) do
        if type(value) == "function" then
            table.insert(names, tostring(key))
        end
    end
    for _, name in ipairs(names) do
        if string.match(name, "^get.*AtWorldPos") then
            local results = { pcall(t[name], t, x, z) }
            local out = {}
            for i = 2, #results do
                table.insert(out, diagValue(results[i]))
            end
            diagPrint("%s:%s(%.1f, %.1f) -> %s %s", label, name, x, z, results[1] and "ok" or "error", table.concat(out, ", "))
        end
    end
end

-- Area of the field whose map value (channels first..first+num-1) lies in
-- lo..hi, optionally only where the mask filter also holds. Returns sum,
-- area, total area, or nil and the error.
local function diagFieldGet(polygon, mapId, first, num, lo, hi, mask)
    local ok, sum, area, total = pcall(function()
        local modifier = DensityMapModifier.new(mapId, first, num, g_terrainNode)
        polygon:applyToModifier(modifier)
        local filter = DensityMapFilter.new(modifier)
        filter:setValueCompareParams(DensityValueCompareType.BETWEEN, lo, hi)
        if mask ~= nil then
            return modifier:executeGet(filter, mask)
        end
        return modifier:executeGet(filter)
    end)
    if not ok then
        return nil, tostring(sum)
    end
    return sum, area, total
end

-- How much of the field has each value of one map: "value:area" pairs, the
-- average of the values above 0 and the total area.
local function diagFieldHistogram(label, polygon, mapId, first, num, maxValue, mask)
    if mapId == nil or first == nil or num == nil then
        diagPrint("%s: no map (id %s, channels %s+%s)", label, tostring(mapId), tostring(first), tostring(num))
        return
    end
    local parts = {}
    local weighted, valued, total = 0, 0, nil
    for v = 0, maxValue do
        local _, area, all = diagFieldGet(polygon, mapId, first, num, v, v, mask)
        if area == nil then
            diagPrint("%s: error %s", label, tostring(all))
            return
        end
        total = all
        if area > 0 then
            table.insert(parts, v .. ":" .. string.format("%.0f", area))
            if v > 0 then
                weighted = weighted + v * area
                valued = valued + area
            end
        end
    end
    local average = valued > 0 and string.format("%.3f", weighted / valued) or "-"
    diagPrint("%s (map %s, channels %d+%d): total %s, average of values > 0: %s", label, tostring(mapId), first, num, tostring(total), average)
    for i = 1, #parts, DIAG_LINE_KEYS * 2 do
        diagPrint("%s values: %s", label, table.concat(parts, " ", i, math.min(i + DIAG_LINE_KEYS * 2 - 1, #parts)))
    end
end

-- Test read of one field from Precision Farming's maps, the way the mod
-- reads stones: the field's polygon over the map, executeGet per value.
local function diagFieldSoil(pf, field)
    local polygon = field ~= nil and call(field, "getDensityMapPolygon") or nil
    if polygon == nil then
        diagPrint("field read: no field polygon")
        return
    end
    diagPrint("field read: field %s, area %s ha", tostring(call(field, "getId")), diagValue(call(field, "getAreaHa") or field.areaHa))
    local soil, ph, n, cover = pf.soilMap, pf.pHMap, pf.nitrogenMap, pf.coverMap
    local mask
    if type(soil) == "table" and soil.bitVectorMap ~= nil and soil.coverChannel ~= nil then
        local ok, value = pcall(function()
            local filter = DensityMapFilter.new(soil.bitVectorMap, soil.coverChannel, 1)
            filter:setValueCompareParams(DensityValueCompareType.BETWEEN, 1, 1)
            return filter
        end)
        if ok then
            mask = value
        else
            diagPrint("field read: sampled mask error %s", tostring(value))
        end
    end
    if type(soil) == "table" then
        diagFieldHistogram("soil type", polygon, soil.bitVectorMap, soil.typeFirstChannel, soil.typeNumChannels, 3)
        diagFieldHistogram("soil sampled", polygon, soil.bitVectorMap, soil.coverChannel, 1, 1)
    end
    if type(ph) == "table" then
        diagFieldHistogram("pH", polygon, ph.bitVectorMap, ph.firstChannel, ph.numChannels, ph.maxValue or 31)
        if mask ~= nil then
            diagFieldHistogram("pH sampled", polygon, ph.bitVectorMap, ph.firstChannel, ph.numChannels, ph.maxValue or 31, mask)
        end
    end
    if type(n) == "table" then
        diagFieldHistogram("N", polygon, n.bitVectorMap, n.firstChannel, n.numChannels, n.maxValue or 45)
        if mask ~= nil then
            diagFieldHistogram("N sampled", polygon, n.bitVectorMap, n.firstChannel, n.numChannels, n.maxValue or 45, mask)
        end
        local offsets = type(n.nOffsetIndexToOffset) == "table" and #n.nOffsetIndexToOffset or 0
        if n.bitVectorMapNOffset ~= nil and offsets > 0 then
            local bits = 1
            while 2 ^ bits < offsets do
                bits = bits + 1
            end
            diagFieldHistogram("N offset", polygon, n.bitVectorMapNOffset, 0, bits, 2 ^ bits - 1)
        end
    end
    if type(cover) == "table" then
        diagFieldHistogram("cover", polygon, cover.bitVectorMap, cover.firstChannel, cover.numChannels, 2 ^ (cover.numChannels or 4) - 1)
    end
end

-- fplDiagnostics [field id]: without an id, the first field the farm owns.
function FPL:consoleDiagnostics(fieldArg)
    local ok, err = pcall(self.runDiagnostics, self, tonumber(fieldArg))
    if not ok then
        diagPrint("diagnostics failed: %s", tostring(err))
    end
    diagPrint("diagnostics done")
end

function FPL:runDiagnostics(wantedId)
    diagPrint("diagnostics %s, farm %s, map %s", FPL.modVersion, tostring(self:getFarmId()), tostring(g_currentMission.missionInfo.mapTitle or ""))

    -- A point in the middle of the field, for the sample reads.
    local x, z, sampleField
    for _, field in ipairs(g_fieldManager:getFields()) do
        local farmland = field.farmland
        local wanted
        if wantedId ~= nil then
            wanted = call(field, "getId") == wantedId
        else
            wanted = farmland ~= nil and g_farmlandManager:getFarmlandOwner(farmland.id) == self:getFarmId()
        end
        if wanted then
            x, z = field:getCenterOfFieldWorldPosition()
            if x ~= nil then
                sampleField = field
                diagPrint("sample point: field %s at %.1f, %.1f (farmland %s)", tostring(field:getId()), x, z, tostring(farmland ~= nil and farmland.id))
                break
            end
        end
    end
    if sampleField == nil then
        diagPrint("sample point: no field %s", wantedId ~= nil and tostring(wantedId) or "owned by the farm")
    end

    local pf = (FS25_precisionFarming ~= nil and FS25_precisionFarming.g_precisionFarming) or g_precisionFarming
    if type(pf) ~= "table" then
        diagPrint("Precision Farming: not loaded")
    else
        diagDescribe("pf", pf)
        for key, value in pairs(pf) do
            -- Its maps and anything else that is an object of its own.
            if type(value) == "table" and getmetatable(value) ~= nil then
                diagDescribe("pf." .. tostring(key), value)
                if x ~= nil then
                    diagReadAt("pf." .. tostring(key), value, x, z)
                end
            end
        end
        -- The tables that turn map values into pH, kg N/ha and soil types.
        diagClassInfo("pf.pHMap", pf.pHMap)
        local maps = { "pHMap", "nitrogenMap", "soilMap", "coverMap" }
        local tables = {
            pHMap = { "pHValues", "pHValuesToDisplay", "valueTransformations", "yieldCurve" },
            nitrogenMap = { "nitrogenValues", "nOffsetIndexToOffset", "initialValues", "applicationRates", "fruitRequirements" },
            soilMap = { "soilTypes" },
            coverMap = {},
        }
        for _, mapName in ipairs(maps) do
            local map = pf[mapName]
            if type(map) == "table" then
                for _, name in ipairs(tables[mapName]) do
                    diagDump("pf." .. mapName .. "." .. name, map[name], 2)
                end
            end
        end
        diagFieldSoil(pf, sampleField)
    end

    local farm = g_farmManager ~= nil and g_farmManager:getFarmById(self:getFarmId()) or nil
    if farm == nil then
        diagPrint("farm: not found")
    else
        diagPrint("balance %s", diagValue(call(farm, "getBalance")))
        local stats = farm.stats
        diagDescribe("farm.stats", stats)
        if type(stats) == "table" then
            diagDescribe("farm.stats.finances", stats.finances)
            if type(stats.financesHistory) == "table" then
                diagPrint("farm.stats.financesHistory: %d entries", #stats.financesHistory)
                diagDescribe("farm.stats.financesHistory[1]", stats.financesHistory[1])
            end
        end
        if FinanceStats ~= nil and type(FinanceStats.statNames) == "table" then
            local names = {}
            for _, name in ipairs(FinanceStats.statNames) do
                local today = type(stats) == "table" and type(stats.finances) == "table" and stats.finances[name] or nil
                table.insert(names, tostring(name) .. "=" .. diagValue(today))
            end
            diagList("FinanceStats.statNames (today)", names)
        end
    end
end

addModEventListener(FarmerPlannerLink)
