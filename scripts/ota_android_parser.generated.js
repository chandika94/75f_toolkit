// Generated from remote_ccu_logs_analyzer.html by scripts/build_ota_android_parser.js.
(function (root) {
'use strict';
  const otaStreamIsEvidence = line => /\b(?:CCU_OTA_PROCESS|OTA_PROCESS|CCU_DOWNLOAD|CCU_SENSOR_OTA|CCU_ALERTS)\s*:|^\s*(?:Sensor (?:Type|connection|version|serial number)|Server (?:Type|Ota status)|Sequence number|Node ota error code|Firmware version)\s*:|\bCmToCcuOtaStatus_t\b|Reboot Alert:|mTitle='(?:FIRMWARE OTA UPDATE|SEQUENCE|DEVICE REBOOT|CM RESET)|\bCCU_SERIAL\s*:\s*(?:[{}[\]]|"|-?\d|true\b|false\b|null\b|[A-F\d]{2}\s|Incoming Hexadecimal:|Message Type:)/i.test(line);
const OTA_DEVICE_TYPE_DEFINITIONS = [
  { ordinal: 0,  deviceName: 'Remote Temperature Sensor', enumConst: 'REMOTE_TEMPERATURE_SENSOR_DEVICE_TYPE', fwFolder: '', component: '', isSensor: false, category: 'Sensor / Node' },
  { ordinal: 1,  deviceName: 'SmartNode', enumConst: 'SMART_NODE_DEVICE_TYPE', fwFolder: 'sn_fw/', component: 'smartnode', isSensor: false, category: 'Node Controller' },
  { ordinal: 2,  deviceName: 'CM4', enumConst: 'CONTROL_MOTE_DEVICE_TYPE', fwFolder: 'cm4_fw/', component: 'cm', isSensor: false, category: 'Control Mote' },
  { ordinal: 3,  deviceName: 'ITM', enumConst: 'ITM_DEVICE_TYPE', fwFolder: 'itm_fw/', component: 'smartstat', isSensor: false, category: 'Thermostat' },
  { ordinal: 4,  deviceName: 'SmartStat Back', enumConst: 'SMART_STAT_BACK_DEVICE_TYPE', fwFolder: '', component: '', isSensor: false, category: 'Backplate' },
  { ordinal: 5,  deviceName: 'HIA', enumConst: 'HIA_DEVICE_TYPE', fwFolder: '', component: '', isSensor: false, category: 'Adapter' },
  { ordinal: 6,  deviceName: 'HyperStat', enumConst: 'HYPER_STAT_DEVICE_TYPE', fwFolder: 'hs_fw/', component: 'hyperstat', isSensor: false, category: 'Thermostat' },
  { ordinal: 7,  deviceName: 'Dummy Device', enumConst: 'DUMMY_DEVICE_TYPE', fwFolder: '', component: '', isSensor: false, category: 'Internal Placeholder' },
  { ordinal: 8,  deviceName: 'HelioNode', enumConst: 'HELIO_NODE_DEVICE_TYPE', fwFolder: 'hn_fw/', component: 'helionode', isSensor: false, category: 'Node Controller' },
  { ordinal: 9,  deviceName: 'HyperStat', enumConst: 'HYPERSTAT_SPLIT_DEVICE_TYPE', fwFolder: 'hs_fw/', component: 'hyperstatsplit', isSensor: false, category: 'Thermostat Split', note: 'HyperStat Split' },
  { ordinal: 10, deviceName: 'ConnectModule', enumConst: 'CONNECT_MODULE_DEVICE_TYPE', fwFolder: 'connect_fw/', component: 'hyperstatsplit', isSensor: false, category: 'Module' },
  { ordinal: 11, deviceName: 'Reserve1', enumConst: 'Reserve1', fwFolder: '', component: '', isSensor: false, category: 'Reserved' },
  { ordinal: 12, deviceName: 'MyStat', enumConst: 'MY_STAT_DEVICE_TYPE', fwFolder: 'ms_fw/', component: 'mystat', isSensor: false, category: 'Thermostat' },
  { ordinal: 13, deviceName: 'MultiSensor2', enumConst: 'WIRED_MULTI_SENSOR_V2', fwFolder: 'multisensor2_fw/', component: 'wiredmultisensor', isSensor: true, category: 'Sensor', note: 'Wired Multi-Sensor v2' },
  { ordinal: 14, deviceName: 'SmartNode', enumConst: 'SMART_NODE2_DEVICE_TYPE', fwFolder: 'sn_fw/', component: 'smartnode', isSensor: false, category: 'Node Controller', note: 'SmartNode 2' },
  { ordinal: 15, deviceName: 'BLESensor', enumConst: 'WIRELESS_SENSOR', fwFolder: 'blesensor_fw/', component: 'Tags.WIRELESS_SENSOR', isSensor: true, category: 'Wireless Sensor', note: 'Wireless BLE Sensor' },
  { ordinal: 16, deviceName: 'MySense', enumConst: 'MySense', fwFolder: 'mysense_fw/', component: 'Tags.MYSENSE', isSensor: true, category: 'Sensor' },
  { ordinal: 17, deviceName: 'IdroCore', enumConst: 'FIRMWARE_DEVICE_IDROCONTROL', fwFolder: 'idrocore_fw/', component: 'Tags.IDRO', isSensor: false, category: 'Idro Control' },
  { ordinal: 18, deviceName: 'IdroComm', enumConst: 'FIRMWARE_DEVICE_IDROCOM', fwFolder: 'idrocomm_fw/', component: 'Tags.IDRO', isSensor: false, category: 'Idro Comm' },
  { ordinal: 19, deviceName: 'MyStat Split', enumConst: 'MYSTAT_SPLIT_DEVICE_TYPE', fwFolder: 'mss_fw/', component: 'mystatSplit', isSensor: false, category: 'Thermostat Split' },
  { ordinal: 20, deviceName: 'VeroSense', enumConst: 'VEROSENSE', fwFolder: 'verosense_fw/', component: 'verosense', isSensor: true, category: 'Sensor' },
  { ordinal: 21, deviceName: 'ConnectModule Sequence', enumConst: 'CONNECT_MODULE_SEQUENCE_TYPE', fwFolder: 'connect_seq/', component: '', isSensor: false, category: 'Sequence File', note: 'Sequence type, not actual FW' }
];

const OTA_DEVICE_TYPE_MAP = {};
OTA_DEVICE_TYPE_DEFINITIONS.forEach(d => {
  OTA_DEVICE_TYPE_MAP[d.ordinal] = d;
});

function getOtaDeviceInfo(val) {
  if (val === undefined || val === null || val === '') return null;
  const num = parseInt(val, 10);
  if (!isNaN(num)) {
    if (num === -1) {
      return { ordinal: -1, deviceName: 'None / Idle', enumConst: 'NONE', isIdle: true, category: 'Idle', note: 'No active device type selected (-1)' };
    }
    if (OTA_DEVICE_TYPE_MAP[num]) {
      return OTA_DEVICE_TYPE_MAP[num];
    }
  }
  const str = String(val).trim();
  const byConst = OTA_DEVICE_TYPE_DEFINITIONS.find(d => d.enumConst.toLowerCase() === str.toLowerCase() || d.deviceName.toLowerCase() === str.toLowerCase());
  if (byConst) return byConst;
  const resolved = resolveOtaFirmwareType(str, 'device');
  if (resolved) return resolved;
  return { ordinal: val, deviceName: String(val), enumConst: String(val), isUnknown: true };
}

function resolveOtaFirmwareType(value, namespace = 'component') {
  const deviceTypes = ['FIRMWARE_DEVICE_WIRELESS_RTH','FIRMWARE_DEVICE_SMART_NODE','FIRMWARE_DEVICE_CONTROL_MOTE',
    'FIRMWARE_DEVICE_SMART_STAT','FIRMWARE_DEVICE_SMART_STAT_REMOTE','FIRMWARE_DEVICE_SMART_LITE',
    'FIRMWARE_DEVICE_SMART_STAT_BACK','FIRMWARE_DEVICE_HYPERSTAT','FIRMWARE_DEVICE_HELIONODE',
    'FIRMWARE_DEVICE_HYPERSTAT_SPLIT','FIRMWARE_DEVICE_CONNECT_MODULE','FIRMWARE_DEVICE_HYPERSTAT_INTERFACE_BOARD',
    'FIRMWARE_DEVICE_MY_STAT','FIRMWARE_DEVICE_WIRED_MULTISENSOR','FIRMWARE_DEVICE_SMART_NODE2',
    'FIRMWARE_DEVICE_WIRELESS_MULTISENSOR','FIRMWARE_DEVICE_MYSENSE','FIRMWARE_DEVICE_IDROCORE',
    'FIRMWARE_DEVICE_IDROCORE_COM','FIRMWARE_DEVICE_MYSTAT_SPLIT','FIRMWARE_DEVICE_VEROSENSE'];
  const components = [0,1,2,3,null,null,4,6,8,9,10,null,12,13,14,15,16,17,18,19,20];
  const sensorAliases = {WIRED_POR_MULTISENSOR:13,WIRELESS_MULTISENSOR:15,MY_SENSE:16,VEROSENSE:20};
  const text = String(value ?? '').trim();
  if (!text) return null;
  let ordinal = null;
  const deviceIndex = /^\d+$/.test(text) && namespace === 'device' ? Number(text) : deviceTypes.indexOf(text);
  if (deviceIndex >= 0 && deviceIndex < deviceTypes.length && components[deviceIndex] === null) {
    return {ordinal:deviceIndex, deviceName:deviceTypes[deviceIndex], enumConst:deviceTypes[deviceIndex], isSensor:false, category:'Device'};
  }
  if (/^\d+$/.test(text)) ordinal = namespace === 'device' ? components[Number(text)] : Number(text);
  else {
    const index = deviceTypes.indexOf(text);
    if (index >= 0) ordinal = components[index];
    else if (namespace === 'sensor' && Object.hasOwn(sensorAliases,text)) ordinal = sensorAliases[text];
  }
  return OTA_DEVICE_TYPE_DEFINITIONS.find(item => ordinal !== null && item.ordinal === ordinal ||
    item.enumConst.toLowerCase() === text.toLowerCase() || item.deviceName.toLowerCase() === text.toLowerCase()) || null;
}

async function scanOtaLogStream(stream, onProgress) {
  const reader = stream.getReader();
  let decoder = null;
  let prefix = new Uint8Array(0);
  let pending = '';
  let discardingLine = false;
  let bytesRead = 0, lastUpdate = 0, lineNumber = 0;
  const parser = createOtaLogParser();
  const isEvidence = line => /\b(?:CCU_OTA_PROCESS|OTA_PROCESS|CCU_DOWNLOAD|CCU_SENSOR_OTA|CCU_ALERTS)\s*:|^\s*(?:Sensor (?:Type|connection|version|serial number)|Server (?:Type|Ota status)|Sequence number|Node ota error code|Firmware version)\s*:|\bCmToCcuOtaStatus_t\b|Reboot Alert:|mTitle='(?:FIRMWARE OTA UPDATE|SEQUENCE|DEVICE REBOOT|CM RESET)|\bCCU_SERIAL\s*:\s*(?:[{}[\]]|"|-?\d|true\b|false\b|null\b|[A-F\d]{2}\s|Incoming Hexadecimal:|Message Type:)/i.test(line);
  const collect = line => {
    lineNumber++;
    if (discardingLine) { discardingLine = false; return; }
    if (line.endsWith('\r')) line = line.slice(0,-1);
    if (isEvidence(line)) {
      if (line.length > 4 * 1024 * 1024) throw new Error(`Log line ${lineNumber} exceeds 4 MB; this is not a supported Android logcat line.`);
      parser.push(line, lineNumber);
    }
  };
  try {
    while (true) {
      const {value, done} = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      let bytes = value;
      if (!decoder) {
        const combined = new Uint8Array(prefix.length + value.length);
        combined.set(prefix); combined.set(value,prefix.length);
        prefix = combined;
        if (prefix.length < 3) continue;
        decoder = new TextDecoder(prefix[0] === 255 && prefix[1] === 254 ? 'utf-16le' : prefix[0] === 254 && prefix[1] === 255 ? 'utf-16be' : 'utf-8');
        bytes = prefix;
        prefix = new Uint8Array(0);
      }
      pending += decoder.decode(bytes, {stream:true});
      let start = 0, end;
      while ((end = pending.indexOf('\n', start)) !== -1) {
        collect(pending.slice(start, end));
        start = end + 1;
      }
      pending = pending.slice(start);
      if (discardingLine) pending = '';
      else if (pending.length > 4 * 1024 * 1024) {
        if (isEvidence(pending)) throw new Error(`Log line ${lineNumber + 1} exceeds 4 MB; this is not a supported Android logcat line.`);
        discardingLine = true;
        pending = '';
      }
      if (onProgress && Date.now() - lastUpdate >= 100) {
        onProgress({bytesRead, attempts:parser.attempts, done:false});
        lastUpdate = Date.now();
        await new Promise(resolve => setTimeout(resolve, 0));
      }
    }
    pending += decoder ? decoder.decode() : new TextDecoder().decode(prefix);
    if (pending) collect(pending);
  } catch (error) {
    await reader.cancel(error);
    throw error;
  } finally {
    reader.releaseLock();
  }
  const result = parser.finish();
  if (onProgress) onProgress({bytesRead, attempts:result.sessions.length, sensorInfoCount:result.sensorInfo?.length || 0, resetAlertCount:result.resetAlerts?.length || 0, done:true});
  return result;
}

function parseOtaLogProgress(content, lineNumbers = null) {
  const parser = createOtaLogParser();
  let index = 0;
  for (const line of content.split(/\r?\n/)) {
    parser.push(line, lineNumbers?.[index] ?? index + 1);
    index++;
  }
  return parser.finish();
}

function createOtaLogParser() {
  let packet = null, target = '', version = '', address = '', latestEvent = null;
  let history = [];
  let startedAt = '';
  let deviceStatus = null;
  let statuses = [], transferStarted = false, explicitRequest = false;
  let kind = 'firmware', serverId = null, sequenceId = null;
  let metadataIdentity = '';
  let startEvidence = [];
  const sessions = [];
  const lifecycleEvents = [];
  const resetAlerts = [];
  const resetAlertBlocks = new Map();
  const resetAlertOccurrences = new Map();
  const sensorOtaCollector = createSensorOtaCollector();
  const sensorInfoCollector = createSensorInfoCollector();
  const metadata = createOtaMetadataCollector(record => {
    const data = record.data, meta = data?.metadata;
    if (!meta) return;
    const sequence = /_SEQUENCE_METADATA$/.test(data.messageType);
    const nextAddress = String(data.lwMeshAddress ?? '');
    const nextServer = data.serverId ?? meta.slaveId ?? null;
    const identity = JSON.stringify([sequence,meta.deviceType,meta.majorVersion,meta.minorVersion,meta.sequenceId,nextAddress,nextServer]);
    if ((kind === 'sequence') !== sequence || (address && nextAddress && address !== nextAddress) ||
        (serverId !== null && nextServer !== null && serverId !== nextServer) ||
        (sequence && sequenceId !== null && sequenceId !== meta.sequenceId) || (metadataIdentity && metadataIdentity !== identity) ||
        (metadataIdentity && (history.length || deviceStatus || errors.length || statuses.some(status => /SUCCEEDED|UPDATE_FAILED|UPDATE_CANCELLED/.test(status.code))))) {
      reset(record.timestamp, '', '', record.start);
      startIndex = record.start;
    }
    kind = sequence ? 'sequence' : 'firmware';
    metadataIdentity = identity;
    serverId = nextServer;
    sequenceId = sequence ? meta.sequenceId ?? null : null;
    if (!startedAt) { startedAt = record.timestamp; startIndex = record.start; }
    if (!startEvidence.length) startEvidence.push({timestamp:record.timestamp,rawRecords:record.rawRecords,rawLineNumbers:record.rawLineNumbers});
    if (nextAddress) address = nextAddress;
    if (sequence) {
      target = 'CONNECT_MODULE_SEQUENCE_TYPE';
      version = meta.sequenceId === undefined ? '' : String(meta.sequenceId);
    } else if (meta.deviceType !== undefined) target = String(meta.deviceType);
  });
  let lineIndex = 0, startIndex = 0;
  let stageTimes = {};
  let errors = [];
  const threadStages = new Map();
  const sequenceRequestThreads = new Set();
  const cmErrorThreads = new Set();
  const save = () => {
    if (target || address || packet || deviceStatus || errors.length) sessions.push({found:true, kind, serverId, sequenceId, packet, history, target, version, address, latestEvent, startedAt, startEvidence, deviceStatus, startIndex, stageTimes, errors, statuses});
  };
  const reset = (timestamp, nextTarget = '', nextVersion = '', boundaryIndex = lineIndex) => {
    save();
    if (sessions.length) {
      sessions.at(-1).nextRequestAt = timestamp;
      sessions.at(-1).nextRequestIndex = boundaryIndex;
    }
    packet = null; history = []; latestEvent = null; deviceStatus = null;
    startedAt = timestamp; startIndex = lineIndex; stageTimes = {}; errors = []; statuses = [];
    address = ''; target = nextTarget; version = nextVersion; transferStarted = false;
    kind = 'firmware'; serverId = null; sequenceId = null;
    metadataIdentity = '';
    startEvidence = [];
    threadStages.clear();
    cmErrorThreads.clear();
  };
  const push = (line, sourceLine) => {
    lineIndex++;
    sensorInfoCollector.push(line, sourceLine, lineIndex);
    sensorOtaCollector.push(line, lineIndex, sourceLine);
    metadata.push(line, lineIndex, sourceLine);
    const eventTimestamp = line.match(/(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || '';
    const sensorLine = line.match(/^(.*?)\bCCU_SENSOR_OTA\s*:\s*(.*)$/i);
    if (sensorLine) return;
    let alertText = line;
    let alertRaw = [line], alertLines = [sourceLine], alertTimestamp = eventTimestamp;
    const alertTag = line.match(/^(.*?)\bCCU_ALERTS\s*:\s*(.*)$/);
    if (alertTag) {
      const thread = alertTag[1].trim().match(/\s(\d+)\s+(\d+)\s+[VDIWEF]\s*$/)?.slice(1).join(':') || '';
      if (/\b(?:Creating alert|Fixing expired event alert)\b/.test(alertTag[2].split('Alert{')[0]) && /Alert\{.*mTitle='(?:DEVICE REBOOT|CM RESET)'/.test(alertTag[2]) && !alertTag[2].includes('}')) {
        if (resetAlertBlocks.size >= 256 && !resetAlertBlocks.has(thread)) throw new Error('Too many unfinished reset alert threads.');
        resetAlertBlocks.set(thread,{text:alertTag[2],raw:[line],lines:[sourceLine],timestamp:eventTimestamp});
        return;
      }
      const block = resetAlertBlocks.get(thread);
      if (block) {
        if (block.text.length + alertTag[2].length > 1024 * 1024 || block.raw.length >= 32) throw new Error(`Reset alert at line ${block.lines[0]} exceeds its supported size.`);
        block.text += '\n' + alertTag[2]; block.raw.push(line); block.lines.push(sourceLine);
        if (!alertTag[2].includes('}')) return;
        resetAlertBlocks.delete(thread);
        alertText = block.text; alertRaw = block.raw; alertLines = block.lines; alertTimestamp = block.timestamp;
      }
    }
    for (const alert of alertText.matchAll(/Alert\{[^}]*\}/g)) {
      const resetTitle = alert[0].match(/\bmTitle='(DEVICE REBOOT|CM RESET)'/)?.[1];
      if (resetTitle) {
        if (!/\b(?:Creating alert|Fixing expired event alert)\b/.test(alertText.split('Alert{')[0])) continue;
        const body = alert[0];
        const id = Number(body.match(/\bid=(\d+)/)?.[1] || 0);
        const eventTime = body.match(/\bstartTime=(\d+)/)?.[1] || '';
        const message = body.match(/\bmMessage='([^']*)'/)?.[1] || '';
        const equipment = body.match(/\bequipName='([^']*)'/)?.[1] || '';
        const address = message.match(/\b(?:address|addr)\s*:\s*(\d+)/i)?.[1] || equipment.match(/-(\d+)$/)?.[1] || '';
        const serverId = message.match(/\b(?:serverId|slaveId)\s*[:=]\s*(\d+)/i)?.[1] ?? null;
        const key = JSON.stringify([resetTitle,body.match(/\bequipId='([^']*)'/)?.[1] || equipment,eventTime || id || message]);
        let record = resetAlertOccurrences.get(key);
        if (!record) {
          record = {title:resetTitle,id,eventTime,message,equipment,address,serverId,timestamp:alertTimestamp,lineNumber:alertLines[0],rawRecords:[],rawLineNumbers:[]};
          resetAlerts.push(record);
          resetAlertOccurrences.set(key,record);
        }
        if (id > 0) record.id = id;
        if (record.rawRecords.length < 64 && !record.rawRecords.includes(alertRaw[0])) {
          record.rawRecords.push(...alertRaw);
          record.rawLineNumbers.push(...alertLines);
        }
        continue;
      }
      const title = alert[0].match(/\bmTitle='((?:FIRMWARE OTA UPDATE|SEQUENCE)[^']*)'/)?.[1];
      if (!title) continue;
      lifecycleEvents.push({kind:'alert', index:lineIndex, lineNumber:sourceLine, timestamp:eventTimestamp, title, raw:line,
        id:Number(alert[0].match(/\bid=(\d+)/)?.[1] || 0),
        address:alert[0].match(/\baddress\s*:\s*(\d+)/i)?.[1] ||
          (/^SEQUENCE/.test(title) ? alert[0].match(/\bequipName='[^']*-(\d+)'/)?.[1] : '') || '',
        version:alert[0].match(/\bwith version\s+([^\s',}]+)/i)?.[1] || '',
        eventTime:alert[0].match(/\bstartTime=(\d+)/)?.[1] || '',
        target:alert[0].match(/\b(?:started|ended) for\s+(\S+)\s+address:/i)?.[1] || '',
        message:alert[0].match(/\bmMessage='([^']*)'/)?.[1] || ''});
    }
    const reboot = line.match(/Reboot Alert:\s*(.*)/i);
    if (reboot) lifecycleEvents.push({kind:'reboot', index:lineIndex, lineNumber:sourceLine, timestamp:eventTimestamp, raw:line,
      address:reboot[1].match(/\baddr\s*:\s*(\d+)/i)?.[1] || '', message:reboot[1]});
    const match = line.match(/^(.*?)\b(CCU_OTA_PROCESS|OTA_PROCESS|CCU_DOWNLOAD|CCU_SERIAL)\s*:\s*(.*)$/i);
    if (!match) return;
    const thread = match[1].trim().match(/\s(\d+)\s+(\d+)\s+[VDIWEF]\s*$/)?.slice(1).join(':') || '';
    if (/^CCU_SERIAL$/i.test(match[2]) &&
        /\bCCU_TO_CM_OVER_USB_(?:FIRMWARE|SEQUENCE)_PACKET(?:_LARGE)?\b/.test(match[3])) {
      if (thread) threadStages.set(thread, 'CCU to CM');
    }
    if (/^CCU_SERIAL$/i.test(match[2]) && !/\bCmToCcuOtaStatus_t\b/i.test(match[3])) return;
    const timestamp = match[1].trim().match(/(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || '';
    const message = match[3];
    if (/\bsequenceRequest:\s*Intent\b|\baddSequenceRequest:/.test(message) && thread) {
      sequenceRequestThreads.add(thread);
      if (sequenceRequestThreads.size > 256) sequenceRequestThreads.delete(sequenceRequestThreads.values().next().value);
    }
    if (/\bhandleOtaUpdateStartRequest:\s*called started a request\b/.test(message)) {
      reset(timestamp);
      if (sequenceRequestThreads.has(thread)) {
        kind = 'sequence';
        target = 'CONNECT_MODULE_SEQUENCE_TYPE';
      }
    }
    const start = message.match(/Starting OTA update for device type\s+(\S+)\s+to version\s+(\S+)/i);
    if (/\bSequence OTA update\b|\bSkipping sequence update\b|\bSEQUENCE_(?:RECEIVED|COPY_AVAILABLE|UPDATE_COMPLETE|UPDATE_FAILED)\b/i.test(message) && kind !== 'sequence') {
      reset(timestamp, 'CONNECT_MODULE_SEQUENCE_TYPE');
      kind = 'sequence';
      startedAt = timestamp;
    }
    if (start) {
      reset(timestamp, start[1], start[2]);
      if (/_SEQUENCE_TYPE$/.test(start[1])) kind = 'sequence';
      explicitRequest = true;
    }
    const instructions = message.match(/Validating update instructions:\s*(\S+)/i);
    if (instructions) {
      const file = instructions[1].match(/(?:^|[/\\])([^/\\]+?)(?:_v|_)(\d+\.\d+)(?:\.\w+)?$/i);
      if (!explicitRequest || transferStarted || history.length || errors.length) reset(timestamp, file?.[1] || '', file?.[2] || '');
      explicitRequest = false;
    }
    if (/CM asks for packet/i.test(message)) threadStages.set(thread, 'CCU to CM');
    if (/CmToCcuOtaStatus_t|CM to Device process/i.test(message)) threadStages.set(thread, 'CM to Device');
    const node = message.match(/Starting to update device with address\s+(\S+)/i);
    if (node) {
      if (transferStarted || (address && address !== node[1])) reset(timestamp, target, version);
      if (!startedAt) { startedAt = timestamp; startIndex = lineIndex; }
      address = node[1];
      transferStarted = true;
    }
    const diagnostic = message.match(/update(?:Ota|SequenceOta)StatusPoint updated\s+(\d+)\s*:\s*([A-Z][A-Z_0-9]+)/);
    if (diagnostic && /^SEQ_/.test(diagnostic[2])) {
      if (kind !== 'sequence' || (address && address !== diagnostic[1]) ||
          (diagnostic[2] === 'SEQ_REQUEST_RECEIVED' && (history.length || errors.length || statuses.some(status => /^SEQ_(?:SUCCEEDED|UPDATE_FAILED|UPDATE_CANCELLED)$/.test(status.code))))) {
        reset(timestamp, 'CONNECT_MODULE_SEQUENCE_TYPE');
      }
      kind = 'sequence';
    }
    if (diagnostic && (!address || address === diagnostic[1])) {
      if (!address) address = diagnostic[1];
      if (!startedAt) { startedAt = timestamp; startIndex = lineIndex; }
      if (statuses.at(-1)?.code !== diagnostic[2]) statuses.push({timestamp, code:diagnostic[2], message:diagnostic[2], lineNumber:sourceLine, raw:line});
    }
    const code = message.match(/\bError type\s*:\s*(\S+)/i)?.[1] || '';
    const errorNode = message.match(/\bDetail\s+(\d+)/i)?.[1] || message.match(/\[Node Address:\s*(\d+)\]/i)?.[1] || diagnostic?.[1] || '';
    const cmReport = /\bError (?:Report|Handling|Detail) from\b/i.test(message);
    const otaError = /^(?:CCU_UPDATE_|FIRMWARE_|OTA_|SEQUENCE_)/.test(code) && code !== 'FIRMWARE_IMAGE_VALID';
    const scoped = !errorNode || !address || errorNode === address;
    if (/\bError Report from\b/i.test(message)) {
      if (otaError && scoped) cmErrorThreads.add(thread);
      else cmErrorThreads.delete(thread);
    }
    if (scoped && /\[SUCCESSFUL\]/.test(message)) statuses.push({timestamp, code:'OTA_SUCCEEDED', message, lineNumber:sourceLine, raw:line});
    const sequenceEnd = message.match(/(?:PcnConnect)?Sequence OTA update (completed|failed) for Node:\s*(\d+)(?:\s*Server Id\s*(\d+))?/i);
    if (sequenceEnd && kind === 'sequence' && (!address || sequenceEnd[2] === address) && (sequenceEnd[3] === undefined || serverId === null || Number(sequenceEnd[3]) === Number(serverId))) {
      address = sequenceEnd[2];
      if (sequenceEnd[3] !== undefined) serverId = Number(sequenceEnd[3]);
      const code = sequenceEnd[1].toLowerCase() === 'completed' ? 'SEQ_SUCCEEDED' : 'SEQ_UPDATE_FAILED';
      statuses.push({timestamp, code, message, lineNumber:sourceLine, raw:line});
      if (code === 'SEQ_UPDATE_FAILED') errors.push({timestamp, code, message, lineNumber:sourceLine, raw:line});
    }
    const failure = scoped && (cmReport ? (otaError || (!code && cmErrorThreads.has(thread))) :
      /\b(?:OTA|SEQ)_(?:UPDATE_(?:FAILED|ABORTED|CANCELLED)|TIMEOUT|FIRMWARE_DOWNLOAD_FAILED|CCU_TO_CM_FAILED|CM_TO_DEVICE_FAILED)\b|\bMAX_REGISTER_COUNT_REACHED\b|\bNODE_STATUS_VALUE_FW_OTA_FAIL_\w+|\[FAILED\]|\bCM_VERSION_LESS_THAN_MINIMUM\b|\b(?:OTA|update|download|validation|metadata|firmware|signature)\b.*\b(?:failed|failure|aborted|cancelled|invalid|timed out)\b|\b(?:failed|unable) to (?:download|update|validate)\b|\b(?:OTA|update|download)\b.*\btimeout (?:occurred|expired|reached)\b/i.test(message));
    if (failure && !/\b(?:timeout check|timeout timer|stopOtaUpdateTimeoutTimer)\b/i.test(message)) {
      if (!address && errorNode) address = errorNode;
      errors.push({timestamp, message, lineNumber:sourceLine, raw:line,
        code:code || diagnostic?.[2] || ''});
    }
    const request = message.match(/\bCM asks for packet\s+(\d+)\s+of\s+(\d+)/i);
    const status = message.match(/\bCM to Device process\s*:\s*State\s*:\s*(\d+|[A-Z_]+)\s+Data\s*:\s*(\d+)/i);
    if (status && /SEQUENCE_/.test(status[1])) kind = 'sequence';
    const state = status ? ({FIRMWARE_RECEIVED:'1', SEQUENCE_RECEIVED:'1', CM_DEVICE_IN_PROGRESS:'2', FIRMWARE_COPY_AVAILABLE:'3', SEQUENCE_COPY_AVAILABLE:'3', CM_DEVICE_TIMEOUT:'4', SEQUENCE_UPDATE_COMPLETE:'5', SEQUENCE_UPDATE_FAILED:'6'}[status[1]] || status[1]) : '';
    const recordStage = (stage, completed = false) => {
      const timing = stageTimes[stage] || (stageTimes[stage] = {startedAt:completed ? '' : timestamp, endedAt:'', lastAt:timestamp});
      const evidence = {timestamp,raw:line,lineNumber:sourceLine};
      if (!timing.startEvidence && timing.startedAt === timestamp) timing.startEvidence = evidence;
      if (completed && !timing.endedAt) timing.endEvidence = evidence;
      timing.lastEvidence = evidence;
      timing.lastAt = timestamp;
      if (completed && !timing.endedAt) timing.endedAt = timestamp;
    };
    if (request) recordStage('CCU to CM');
    if (/CmToCcuOtaStatus_t/i.test(message) || status) recordStage('CM to Device');
    if (scoped && /\b(?:OTA|SEQ)_CCU_TO_CM_UPDATE_STARTED\b/.test(message)) recordStage('CCU to CM');
    if ((scoped && /\b(?:OTA|SEQ)_CCU_TO_CM_FIRMWARE_RECEIVED\b/.test(message)) || state === '1' || state === '3') {
      recordStage('CCU to CM',true);
      if (state === '3') stageTimes['CCU to CM'].cached = true;
    }
    if (scoped && /\b(?:OTA|SEQ)_CM_TO_DEVICE_PACKET_STARTED\b/.test(message)) recordStage('CM to Device');
    if (status) deviceStatus = {raw:line,lineNumber:sourceLine,state, stateName:(kind === 'sequence' ?
      ['NO_INFO_STATE','SEQUENCE_RECEIVED','CM_DEVICE_IN_PROGRESS','SEQUENCE_COPY_AVAILABLE','CM_DEVICE_TIMEOUT','SEQUENCE_UPDATE_COMPLETE','SEQUENCE_UPDATE_FAILED'] :
      ['NO_INFO_STATE','FIRMWARE_RECEIVED','CM_DEVICE_IN_PROGRESS','FIRMWARE_COPY_AVAILABLE','CM_DEVICE_TIMEOUT'])[Number(state)] || state, data:status[2], timestamp};
    if (state === '4') errors.push({timestamp, message:'CM-to-device OTA transfer timed out (CM_DEVICE_TIMEOUT).', code:'CM_DEVICE_TIMEOUT', lineNumber:sourceLine, raw:line});
    if (kind === 'sequence' && state === '5') statuses.push({timestamp,code:'SEQ_SUCCEEDED',message,lineNumber:sourceLine,raw:line});
    if (kind === 'sequence' && state === '6') errors.push({timestamp,code:'SEQ_UPDATE_FAILED',message,lineNumber:sourceLine,raw:line});
    const devicePacket = state === '2' ? status[2] : null;
    const knownTotal = history.at(-1)?.total;
    if (request || (devicePacket !== null && knownTotal) || /\btotalPackets\b/i.test(message) || /\bcurrentRunningPacket\b/i.test(message)) {
      const total = request ? [null,request[2]] : devicePacket !== null ? [null,knownTotal] : message.match(/\btotalPackets\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
      const current = request ? [null,request[1]] : devicePacket !== null ? [null,devicePacket] : message.match(/\bcurrentRunningPacket\s*[:=]\s*(-?\d+(?:\.\d+)?)/i);
      const totalValue = total ? Number(total[1]) : NaN;
      const currentValue = current ? Number(current[1]) : NaN;
      const valid = Number.isSafeInteger(totalValue) && totalValue > 0 &&
        Number.isSafeInteger(currentValue) && currentValue >= 0 && currentValue <= totalValue;
      packet = {total: total?.[1] ?? '', current: current?.[1] ?? '', timestamp, valid,raw:line,lineNumber:sourceLine,
        stage:threadStages.get(thread) || 'Unclassified',
        percent: valid ? currentValue / totalValue * 100 : null};
      if (valid) {
        if (packet.stage !== 'Unclassified') recordStage(packet.stage,currentValue === totalValue);
        const last = history.at(-1);
        if (last && last.stage === packet.stage && Number(last.total) === totalValue && Number(last.current) === currentValue) history[history.length - 1] = packet;
        else history.push(packet);
      }
    }
    if (startEvidence.length < 32 && (
        timestamp === startedAt || (!history.length && !deviceStatus &&
        /download|validat|metadata|Starting|started a request|\[STARTUP\]/i.test(message)))) {
      startEvidence.push({timestamp,raw:line,lineNumber:sourceLine});
    }
    if (failure || start || node || /CmToCcuOtaStatus_t|CM to Device process/i.test(message) || /\[(?:DOWNLOAD|VALIDATION|METADATA|BINARY|STARTUP|UPDATE)\]/i.test(message) ||
        /(?:OTA_UPDATE_(?:FAILED|COMPLETED|SUCCESS)|download (?:complete|failed))/i.test(message)) {
      latestEvent = {timestamp, tag: match[2], message};
    }
  };
  return {push, get attempts() { return sessions.length + (target || address || packet || deviceStatus || errors.length ? 1 : 0); }, finish() {
    save();
    const reboots = metadata.finish(sessions);
    attachOtaSensorReports(sessions, sensorOtaCollector.finish());
    const sensorInfo = sensorInfoCollector.finish();
    attachOtaSensorTargets(sessions,sensorInfo);
    attachOtaLifecycle(sessions, lifecycleEvents.concat(reboots).sort((a,b) => a.index - b.index));
    return {found:sessions.length > 0 || sensorInfo.length > 0 || resetAlerts.length > 0, packet, history, target, version, address, latestEvent, sessions, deviceStatus, sensorInfo,resetAlerts};
  }};
}

function createSensorOtaCollector() {
  const threads = new Map(), reports = [];
  let lastThread = null;
  const push = (line,index,sourceLine) => {
    const tagged = line.match(/^(.*?)\bCCU_SENSOR_OTA\s*:\s*(.*)$/i);
    const thread = tagged ? tagged[1].trim().match(/\s(\d+)\s+(\d+)\s+[VDIWEF]\s*$/)?.slice(1).join(':') || '' : lastThread;
    const message = tagged ? tagged[2].trim() : line.trim();
    if (!tagged && (!/^(?:Server (?:Type|Ota status)|Sequence number|Node ota error code|Firmware version)\s*:/i.test(message) ||
        threads.get(thread)?.lastLine + 1 !== sourceLine)) return;
    const timestamp = tagged?.[1].match(/(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || '';
    if (/^Sensor Info for/i.test(message)) { threads.delete(thread); return; }
    const header = message.match(/^Sensor OTA Update - Address:\s*(\d+),\s*Status:\s*(\w+)/i);
    if (header) {
      if (!threads.has(thread) && threads.size >= 256) throw new Error('Too many unfinished sensor OTA diagnostic threads.');
      threads.set(thread,{address:header[1],nodeState:header[2],index,header:line,headerLine:sourceLine,lastLine:sourceLine});
      reports.push({address:header[1],nodeState:header[2],index,timestamp,lineNumber:sourceLine,raw:line});
      lastThread = thread;
      return;
    }
    const failure = message.match(/Triggering Sensor OTA Fail Alert for deviceType:\s*(\w+),\s*address:\s*(\d+),\s*serverId:\s*([^,]+)/i);
    if (failure) {
      reports.push({address:failure[2],sensorType:failure[1],sensorAddress:failure[3].trim(),
        state:'SERVER_OTA_STATE_SERVER_OTA_FAIL',index,timestamp,lineNumber:sourceLine,raw:line});
      return;
    }
    const context = threads.get(thread);
    if (!context) return;
    const sensor = message.match(/^Sensor Address:\s*([^,\s]+)/i);
    if (sensor) {
      context.record = {address:context.address,nodeState:context.nodeState,reportIndex:context.index,index,timestamp,
        sensorAddress:sensor[1],lineNumber:sourceLine,rawRecords:[context.header],rawLineNumbers:[context.headerLine]};
      reports.push(context.record);
    }
    const record = context.record;
    if (!record || (!sensor && !/^(?:Server (?:Type|Ota status)|Sequence number|Node ota error code|Firmware version)\s*:/i.test(message))) return;
    if (record.rawRecords.length >= 8) throw new Error(`Sensor OTA record at line ${sourceLine} exceeds its expected field count.`);
    record.rawRecords.push(line); record.rawLineNumbers.push(sourceLine);
    const type = message.match(/Server Type:\s*(\w+)/i);
    const state = message.match(/Server Ota status:\s*(\w+)/i);
    const packet = message.match(/Sequence number:\s*(\d+)/i);
    const error = message.match(/Node ota error code:\s*(\w+?)(?=Firmware version:|[\s,]|$)/i);
    const version = message.match(/Firmware version:\s*(?:major\s+(\d+)\s+(\d+)|(\d+)\.(\d+))/i);
    if (type) record.sensorType = type[1];
    if (state) record.state = state[1];
    if (packet) record.packet = Number(packet[1]);
    if (error) record.error = error[1];
    if (version) record.version = `${version[1] ?? version[3]}.${version[2] ?? version[4]}`;
    context.lastLine = sourceLine; lastThread = thread;
  };
  return {push,finish:() => reports};
}

function createSensorInfoCollector() {
  const threads = new Map();
  const sensors = new Map();
  let lastThread = null;
  const flush = context => {
    const record = context?.record;
    if (!record) return;
    context.record = null;
    const key = JSON.stringify([record.address,record.sensorAddress,record.typeCode ?? '']);
    let sensor = sensors.get(key);
    if (!sensor) {
      sensor = {address:record.address,sensorAddress:record.sensorAddress,typeCode:record.typeCode,observations:[]};
      sensors.set(key,sensor);
    }
    const previous = sensor.observations.at(-1);
    const state = JSON.stringify([record.connection,record.version,record.serialNumber]);
    if (previous?.state === state) {
      previous.lastSeen = record.timestamp;
      previous.reports++;
      previous.rawRecords = record.rawRecords;
      previous.rawLineNumbers = record.rawLineNumbers;
    } else sensor.observations.push({...record,state,firstSeen:record.timestamp,lastSeen:record.timestamp,reports:1,
      firstEvidence:{rawRecords:record.rawRecords,rawLineNumbers:record.rawLineNumbers}});
  };
  const push = (line, sourceLine, index) => {
    const tagged = line.match(/^(.*?)\bCCU_SENSOR_OTA\s*:\s*(.*)$/i);
    let thread, message, timestamp = '';
    if (tagged) {
      thread = tagged[1].trim().match(/\s(\d+)\s+(\d+)\s+[VDIWEF]\s*$/)?.slice(1).join(':') || '';
      message = tagged[2].trim();
      timestamp = tagged[1].match(/(?:\d{4}-\d{2}-\d{2}|\d{2}-\d{2})\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || '';
    } else {
      if (!/^\s*Sensor (?:Type|connection|version|serial number)\s*:/i.test(line)) return;
      thread = lastThread;
      message = line.trim();
      if (!threads.get(thread)?.record || threads.get(thread).lastLine + 1 !== sourceLine) return;
    }
    const header = message.match(/^Sensor Info for\s*-\s*Address:\s*(\d+)/i);
    if (header) {
      flush(threads.get(thread));
      if (!threads.has(thread) && threads.size >= 256) throw new Error('Too many unfinished Sensor Info diagnostic threads.');
      threads.set(thread,{address:header[1],header:line,headerLine:sourceLine,record:null,lastLine:sourceLine});
      lastThread = thread;
      return;
    }
    const context = threads.get(thread);
    if (!context) return;
    if (/^Sensor OTA Update|^Sensor Info for/i.test(message)) {
      flush(context);
      threads.delete(thread);
      return;
    }
    const address = message.match(/^Sensor Address:\s*([^,\s]+)\s*$/i);
    if (address) {
      flush(context);
      context.record = {address:context.address,sensorAddress:address[1],timestamp,index,
        rawRecords:[context.header,line],rawLineNumbers:[context.headerLine,sourceLine]};
    } else {
      const field = message.match(/^Sensor (Type|connection|version|serial number)\s*:\s*(.*?)\s*$/i);
      if (!field || !context.record) return;
      const names = {type:'typeCode',connection:'connection',version:'version','serial number':'serialNumber'};
      if (context.record.rawRecords.length >= 6) throw new Error(`Sensor Info at line ${sourceLine} exceeds its expected field count.`);
      context.record[names[field[1].toLowerCase()]] = field[2];
      context.record.rawRecords.push(line);
      context.record.rawLineNumbers.push(sourceLine);
      if (timestamp) context.record.timestamp = timestamp;
    }
    context.lastLine = sourceLine;
    lastThread = thread;
    if (/^Sensor serial number\s*:/i.test(message)) flush(context);
  };
  return {push,finish() {
    for (const context of threads.values()) flush(context);
    return [...sensors.values()];
  }};
}

function attachOtaMetadata(sessions, content, lineNumbers) {
  const collector = createOtaMetadataCollector();
  let index = 0;
  for (const line of content.split(/\r?\n/)) {
    index++;
    collector.push(line, index, lineNumbers?.[index - 1] ?? index);
  }
  collector.finish(sessions);
}

function createOtaMetadataCollector(onRecord = null) {
  const blocks = new Map();
  const hexBlocks = new Map();
  const records = [];
  const reboots = [];
  const push = (line, index, sourceLine) => {
    const match = line.match(/^(.*?)\bCCU_SERIAL\s*:\s*(.*)$/);
    if (!match) return;
    const thread = match[1].trim().match(/\s(\d+)\s+(\d+)\s+[VDIWEF]\s*$/)?.slice(1).join(':') || '';
    const body = match[2].trim();
    const serialType = body.match(/^Message Type:\s*(SnRebootIndicationMessage_t|PcnRebootIndicationMessage_t)$/);
    if (/^Message Type:/.test(body)) {
      hexBlocks.delete(thread);
      if (serialType) {
        if (hexBlocks.size >= 256) throw new Error('Too many unfinished serial reboot messages.');
        hexBlocks.set(thread,{bytes:[], raw:[], lines:[], start:index, pcn:serialType[1].startsWith('Pcn'), timestamp:match[1].match(/(?:\d{4}-)?\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || ''});
      }
    }
    const hex = hexBlocks.get(thread);
    if (hex) {
      hex.raw.push(line); hex.lines.push(sourceLine);
      const bytes = body.replace(/^Incoming Hexadecimal:\s*/, '');
      if (/^(?:[a-f\d]{2}\s+)*[a-f\d]{2}$/i.test(bytes)) {
        // Packed SN reboot: nodeStatus is byte 60; PCN appends a server ID.
        const expected = hex.pcn ? 62 : 61;
        const values = bytes.split(/\s+/);
        if (hex.bytes.length + values.length > expected) throw new Error(`Serial reboot packet at line ${sourceLine} exceeds its ${expected}-byte structure.`);
        for (const byte of values) hex.bytes.push(parseInt(byte,16));
        if (hex.bytes.length >= expected) {
          hexBlocks.delete(thread);
          if (hex.bytes.length === expected) reboots.push({kind:'reboot', index:hex.start, lineNumber:hex.lines[0], timestamp:hex.timestamp,
            address:String(hex.bytes[1] | hex.bytes[2] << 8), nodeStatus:hex.bytes[60],
            firmwareVersion:`${hex.bytes[3]}.${hex.bytes[4]}`, secondaryFirmwareVersion:`${hex.bytes[5]}.${hex.bytes[6]}`,
            deviceTypeCode:hex.bytes[8], pcn:hex.pcn, serverId:hex.pcn ? hex.bytes[61] : null,
            message:`${hex.pcn ? 'PCN' : 'SN'} reboot packet; nodeStatus: ${hex.bytes[60]}; primary firmware: ${hex.bytes[3]}.${hex.bytes[4]}; secondary firmware: ${hex.bytes[5]}.${hex.bytes[6]}`,
            rawRecords:hex.raw, rawLineNumbers:hex.lines});
        }
      } else if (hex.raw.length > 12) hexBlocks.delete(thread);
    }
    if (body.startsWith('{') && !blocks.has(thread)) {
      if (!blocks.has(thread) && blocks.size >= 256) throw new Error('Too many unfinished CCU_SERIAL JSON messages.');
      blocks.set(thread,{parts:[], raw:[], lines:[], size:0, depth:0, start:index, timestamp:match[1].match(/(?:\d{4}-)?\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}(?:\.\d+)?/)?.[0] || ''});
    }
    const block = blocks.get(thread);
    if (!block) return;
    block.size += line.length;
    if (block.size > 1024 * 1024) throw new Error(`CCU_SERIAL JSON at line ${sourceLine} exceeds the 1 MB per-message limit.`);
    block.parts.push(body); block.raw.push(line); block.lines.push(sourceLine);
    const structural = body.replace(/"(?:\\.|[^"\\])*"/g,'');
    block.depth += (structural.match(/{/g) || []).length - (structural.match(/}/g) || []).length;
    if (block.depth > 0) return;
    blocks.delete(thread);
    if (!/_(?:FIRMWARE|SEQUENCE)_METADATA|CM_TO_CCU_OVER_USB_(?:SN|PCN)_REBOOT/.test(block.parts.join(''))) return;
    let data;
    try {
      data = JSON.parse(block.parts.join('\n'));
    } catch (error) {
      records.push({start:block.start, error:`Invalid firmware metadata JSON: ${error.message}`, timestamp:block.timestamp, rawRecords:block.raw, rawLineNumbers:block.lines});
      return;
    }
    if (typeof data.messageType === 'string' && /_(?:FIRMWARE|SEQUENCE)_METADATA$/.test(data.messageType)) {
      const record = {start:block.start, data, timestamp:block.timestamp, rawRecords:block.raw, rawLineNumbers:block.lines};
      records.push(record);
      if (onRecord) onRecord(record);
    } else if (/CM_TO_CCU_OVER_USB_(?:SN|PCN)_REBOOT/.test(data.messageType || '')) {
      reboots.push({kind:'reboot', index:block.start, lineNumber:block.lines[0], timestamp:block.timestamp,
        address:String(data.smartNodeAddress ?? ''), nodeStatus:data.nodeStatus,
        firmwareVersion:Number.isInteger(data.smartNodeMajorFirmwareVersion) && Number.isInteger(data.smartNodeMinorFirmwareVersion) ? `${data.smartNodeMajorFirmwareVersion}.${data.smartNodeMinorFirmwareVersion}` : '',
        secondaryFirmwareVersion:Number.isInteger(data.rtsMajorFirmwareVersion) && Number.isInteger(data.rtsMinorFirmwareVersion) ? `${data.rtsMajorFirmwareVersion}.${data.rtsMinorFirmwareVersion}` : '',
        pcn:/PCN/.test(data.messageType), serverId:data.serverId ?? null,
        deviceType:data.smartNodeDeviceType || '', message:`${data.messageType}; nodeStatus: ${data.nodeStatus}`,
        rawRecords:block.raw, rawLineNumbers:block.lines});
    }
  };
  return {push, finish(sessions) {
    for (const session of sessions) session.metadata = [];
    for (const block of blocks.values()) {
      if (/_(?:FIRMWARE|SEQUENCE)_METADATA/.test(block.parts.join(''))) records.push({start:block.start, error:'Incomplete firmware metadata JSON in the log.', timestamp:block.timestamp, rawRecords:block.raw, rawLineNumbers:block.lines});
    }
    for (const {start, ...record} of records) {
      let session = sessions.filter(candidate => candidate.startIndex <= start &&
        (candidate.nextRequestIndex === undefined || start < candidate.nextRequestIndex) &&
        (record.data?.lwMeshAddress === undefined || !candidate.address || candidate.address === String(record.data.lwMeshAddress))).at(-1);
      if (!session) {
        const sequence = /_SEQUENCE_METADATA/.test(record.rawRecords.join('\n'));
        session = {found:true,kind:sequence ? 'sequence' : 'firmware',target:sequence ? 'CONNECT_MODULE_SEQUENCE_TYPE' : 'Unknown OTA target',
          address:String(record.data?.lwMeshAddress ?? ''),version:'',startIndex:start,startedAt:record.timestamp,history:[],stageTimes:{},metadata:[],errors:[],statuses:[]};
        sessions.push(session);
      }
      if (session) {
        session.metadata.push(record);
        if (record.error) (session.errors ||= []).push({timestamp:record.timestamp,code:'INVALID_OTA_METADATA',message:record.error,
          lineNumber:record.rawLineNumbers[0],rawRecords:record.rawRecords,rawLineNumbers:record.rawLineNumbers});
        const firmware = record.data?.metadata;
        if (firmware) {
          if (/_SEQUENCE_METADATA$/.test(record.data.messageType)) {
            session.kind = 'sequence';
            session.sequenceId = firmware.sequenceId;
            session.version = firmware.sequenceId === undefined ? '' : String(firmware.sequenceId);
            session.target = 'CONNECT_MODULE_SEQUENCE_TYPE';
            session.sequenceName = Array.isArray(firmware.name) ? new TextDecoder().decode(Uint8Array.from(firmware.name)).replace(/\0.*$/s,'') : String(firmware.name ?? '');
          } else {
            if (firmware.deviceType !== undefined) session.target = resolveOtaFirmwareType(firmware.deviceType)?.enumConst || String(firmware.deviceType);
            if (Number.isInteger(firmware.majorVersion) && Number.isInteger(firmware.minorVersion)) session.version = `${firmware.majorVersion}.${firmware.minorVersion}`;
          }
          session.serverId = record.data.serverId ?? firmware.slaveId ?? session.serverId ?? null;
        }
      }
    }
    blocks.clear();
    hexBlocks.clear();
    return reboots;
  }};
}

function attachOtaSensorReports(sessions, reports) {
  const sourceSessions = sessions.slice();
  const inferred = new Map();
  for (const report of reports) {
    if (!report.sensorAddress) continue;
    const info = resolveOtaFirmwareType(report.sensorType,'sensor');
    let session = sourceSessions.filter(candidate => candidate.kind !== 'sequence' && candidate.address === report.address &&
      candidate.startIndex <= report.index).at(-1);
    const requestIndex = session?.startIndex ?? 0;
    if (session && report.sensorType && (resolveOtaFirmwareType(session.target)?.enumConst || session.target) !== (info?.enumConst || report.sensorType)) {
      // Other sensor families in the same status report are not this image's targets.
      if (resolveOtaFirmwareType(session.target)?.isSensor) continue;
      session = null;
    }
    if (!session) {
      const key = `${requestIndex}:${report.address}:${report.sensorType}`;
      session = inferred.get(key);
      if (!session) {
        session = {found:true, kind:'firmware', isSensor:true, target:info?.enumConst || report.sensorType || 'Sensor OTA', version:'', address:report.address,
          startIndex:report.reportIndex ?? report.index, startedAt:report.timestamp, history:[], packet:null, stageTimes:{}, errors:[], statuses:[]};
        inferred.set(key,session);
        sessions.push(session);
      }
    }
    const sensors = session.sensors || (session.sensors = []);
    const reportType = info?.enumConst || report.sensorType || session.target;
    let sensor = sensors.find(item => sensorAddressKey(item.address) === sensorAddressKey(report.sensorAddress) &&
      (resolveOtaFirmwareType(item.type,'sensor')?.enumConst || item.type) === reportType);
    if (!sensor) {
      sensor = {address:report.sensorAddress, type:report.sensorType || session.target, rawRecords:[], rawLineNumbers:[],history:[]};
      sensors.push(sensor);
    }
    if (!sensor.rawRecords.length || sensor.state !== report.state || sensor.packet !== report.packet || sensor.version !== report.version || sensor.error !== report.error) {
      sensor.rawRecords.push(...(report.rawRecords || [report.raw]));
      sensor.rawLineNumbers.push(...(report.rawLineNumbers || [report.lineNumber]));
      sensor.history.push({timestamp:report.timestamp,state:report.state,packet:report.packet,version:report.version,error:report.error});
    }
    if (!sensor.startedAt && report.state === 'SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS') sensor.startedAt = report.timestamp;
    if (!sensor.endedAt && /^SERVER_OTA_STATE_SERVER_(?:UPDATE_PASS|OTA_FAIL)$/.test(report.state)) sensor.endedAt = report.timestamp;
    if (report.state === 'SERVER_OTA_STATE_SERVER_UPDATE_IN_PROGRESS') {
      const timing = session.stageTimes['Device to Sensor'] ||= {startedAt:report.timestamp,endedAt:'',lastAt:report.timestamp};
      timing.lastAt = report.timestamp;
    }
    Object.assign(sensor,{state:report.state, packet:report.packet, version:report.version, error:report.error, timestamp:report.timestamp, lineNumber:report.lineNumber});
    if (report.state === 'SERVER_OTA_STATE_SERVER_OTA_FAIL' && !session.errors.some(error => error.sensorAddress === report.sensorAddress && error.sensorType === report.sensorType)) {
      session.errors.push({...report, sensorType:report.sensorType, code:report.error || 'SENSOR_OTA_FAILED',
        message:`${report.sensorType} sensor ${report.sensorAddress}: ${report.error || 'Sensor OTA failed (failure alert recorded)'}`});
    }
  }
  for (const header of reports.filter(report => !report.sensorAddress)) {
    if (sessions.some(session => session.address === header.address && session.startIndex <= header.index &&
      (session.isSensor || resolveOtaFirmwareType(session.target)?.isSensor))) continue;
    sessions.push({found:true, kind:'firmware', isSensor:true, target:'Sensor OTA', version:'', address:header.address,
      startIndex:header.index, startedAt:header.timestamp, history:[], packet:null, stageTimes:{}, errors:[], statuses:[]});
  }
  sessions.sort((a,b) => a.startIndex - b.startIndex);
  for (const session of sessions.filter(candidate => candidate.isSensor || candidate.sensors?.length || resolveOtaFirmwareType(candidate.target)?.isSensor)) {
    const next = sourceSessions.find(candidate => candidate.address === session.address && candidate.startIndex > session.startIndex);
    const headers = reports.filter(report => !report.sensorAddress && report.address === session.address &&
      report.index >= session.startIndex && (!next || report.index < next.startIndex));
    const last = headers.at(-1);
    for (const header of headers) {
      if (session.statuses.at(-1)?.code !== header.nodeState) session.statuses.push({...header,code:header.nodeState,message:header.nodeState});
    }
    session.sensorNodeState = last?.nodeState || '';
    if (last?.nodeState === 'NODE_OTA_STATE_ALL_SENSORS_DISCONNECTED') {
      session.errors.push({...last,code:last.nodeState,message:'All sensors disconnected; sensor OTA did not complete successfully.'});
    }
    session.sensorDoneAt = last?.nodeState === 'NODE_OTA_STATE_ALL_SENSORS_OTA_DONE' ? last.timestamp : '';
    const inProgress = headers.find(header => header.nodeState === 'NODE_OTA_STATE_SENSOR_OTA_IN_PROGRESS');
    const imageReceived = headers.find(header => /^NODE_OTA_STATE_IMAGE_(?:RECEIVED|ALREADY_PRESENT)$/.test(header.nodeState));
    if (imageReceived) {
      const timing = session.stageTimes['CM to Device'] ||= {startedAt:'',endedAt:'',lastAt:imageReceived.timestamp};
      timing.endedAt = imageReceived.timestamp;
      timing.lastAt = imageReceived.timestamp;
      timing.endEvidence = imageReceived;
      timing.lastEvidence = imageReceived;
      timing.cached = imageReceived.nodeState === 'NODE_OTA_STATE_IMAGE_ALREADY_PRESENT';
    }
    if (inProgress || session.sensors?.length) {
      const timing = session.stageTimes['Device to Sensor'] ||= {startedAt:inProgress?.timestamp || '',endedAt:'',lastAt:last?.timestamp || ''};
      if (inProgress) {
        timing.startedAt = inProgress.timestamp;
        timing.startEvidence = inProgress;
      }
      if (last) {
        timing.lastAt = last.timestamp;
        timing.lastEvidence = last;
      }
      if (session.sensorDoneAt) {
        timing.endedAt = session.sensorDoneAt;
        timing.endEvidence = last;
      }
    }
  }
}

function sensorAddressKey(value) {
  const text = String(value ?? '').trim().replace(/^0x/i,'');
  return /^[a-f\d]+$/i.test(text) ? text.toLowerCase().replace(/^0+(?=.)/,'') : text;
}

function formatSensorAddress(value, compact = false) {
  const text = String(value ?? '');
  const hex = text.replace(/^0x/i,'');
  return /^(?:[a-f\d]{2})$/i.test(hex) ? compact ? `${hex.toLowerCase()} (${parseInt(hex,16)})` : `Hex: ${hex.toLowerCase()} | Dec: ${parseInt(hex,16)}` : text;
}

function otaSensorAddresses(session) {
  return [...new Map([...(session.sensors || []),...(session.sensorTargets || [])].map(sensor => [sensorAddressKey(sensor.address),sensor.address])).values()]
    .map(formatSensorAddress).join(', ');
}

function attachOtaSensorTargets(sessions, sensorInfo) {
  for (const session of sessions) {
    if (!resolveOtaFirmwareType(session.target)?.isSensor && !session.isSensor && !session.sensors?.length) continue;
    const next = sessions.find(candidate => candidate.address === session.address && candidate.startIndex > session.startIndex);
    const target = resolveOtaFirmwareType(session.target);
    session.sensorTargets = sensorInfo.filter(sensor => sensor.address === session.address &&
      (!target?.isSensor || resolveOtaFirmwareType(sensor.typeCode,'device')?.enumConst === target.enumConst)).flatMap(sensor => {
        const observations = sensor.observations.filter(record => !next || (record.index ?? Infinity) < next.startIndex);
        const record = observations.at(-1);
        return record ? [{address:sensor.sensorAddress,typeCode:sensor.typeCode,serialNumber:record.serialNumber,version:record.version,
          timestamp:record.lastSeen,source:'Sensor Info diagnostic'}] : [];
      });
    for (const sensor of session.sensors || []) {
      const matches = session.sensorTargets.filter(target => sensorAddressKey(target.address) === sensorAddressKey(sensor.address) &&
        resolveOtaFirmwareType(target.typeCode,'device')?.enumConst === resolveOtaFirmwareType(sensor.type,'sensor')?.enumConst);
      if (matches.length === 1) sensor.serialNumber = matches[0].serialNumber;
    }
  }
}

function decodeOtaMetadataName(value) {
  let bytes = value;
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*\]$/.test(text)) bytes = JSON.parse(text);
    else if (/^(?:0x[0-9a-f]{2})(?:[\s,]+(?:0x)?[0-9a-f]{2})*$/i.test(text) ||
      /^[0-9a-f]{2}(?:[\s,]+[0-9a-f]{2})+$/i.test(text)) {
      bytes = text.split(/[\s,]+/).map(byte => parseInt(byte.replace(/^0x/i,''),16));
    } else return value;
  }
  if (!Array.isArray(bytes) || !bytes.every(byte => Number.isInteger(byte) && byte >= -128 && byte <= 255)) {
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  return new TextDecoder().decode(Uint8Array.from(bytes)).replace(/\0.*$/s,'');
}

function decodeOtaNodeStatus(value) {
  if (typeof value === 'string' && !/^(?:0x[0-9a-f]+|\d+)$/i.test(value.trim())) return null;
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 255) return null;
  const type = numeric & 7, result = numeric >>> 3;
  if (type !== 1 && type !== 3) return null;
  const suffix = type === 3 && result >= 1 && result <= 3 ? null :
    ['SUCCESSFUL','FAIL_REBOOT_INTERRUPTION','FAIL_NOT_FOR_ME_DEV_TYPE','FAIL_NOT_FOR_ME_FW_VERSION','FAIL_IMAGE_SIZE','FAIL_EXT_FLASH_ERROR','FAIL_IMAGE_VERIFICATION','FAIL_INACTIVITY_TIMEOUT'][result];
  return {numeric, type:type === 3 ? 'Sequence OTA' : 'Firmware OTA', code:suffix ? `NODE_STATUS_VALUE_FW_OTA_${suffix}` : 'UNKNOWN_NODE_STATUS',
    success:result === 0, failed:result >= 1 && result <= 7 && (type !== 3 || result >= 4)};
}

function attachOtaLifecycle(sessions, events) {
  const associations = new Map();
  for (const session of sessions) {
    session.alerts = [];
    session.reboots = [];
    session.endedAt = '';
    session.warnings = [];
  }
  for (const event of events) {
    if (!event.address) continue;
    const key = `${event.title}|${event.address}|${event.version}|${event.eventTime}`;
    let session = event.kind === 'alert' && event.eventTime ? associations.get(key) : null;
    const nodeStatus = event.kind === 'reboot' ? decodeOtaNodeStatus(event.nodeStatus ?? event.message.match(/\bNode status:\s*(0x[0-9a-f]+|\d+)\b/i)?.[1]) : null;
    const rebootType = nodeStatus?.type || (/\bSEQUENCE_OTA\b/.test(event.message) ? 'Sequence OTA' : /\bFIRMWARE_OTA\b/.test(event.message) ? 'Firmware OTA' : '');
    const alertTarget = event.kind === 'alert' && resolveOtaFirmwareType(event.target,'sensor');
    if (!session) session = sessions.filter(candidate => candidate.address === event.address &&
      (!rebootType || (candidate.kind === 'sequence') === (rebootType === 'Sequence OTA')) &&
      (event.kind !== 'reboot' || !(candidate.isSensor || resolveOtaFirmwareType(candidate.target)?.isSensor)) &&
      (!alertTarget || resolveOtaFirmwareType(candidate.target)?.enumConst === alertTarget.enumConst) &&
      (event.serverId === undefined || event.serverId === null || candidate.serverId === null || candidate.serverId === undefined || Number(event.serverId) === Number(candidate.serverId)) &&
      (event.kind !== 'alert' || (candidate.kind === 'sequence') === /^SEQUENCE/.test(event.title)) &&
      candidate.startIndex <= event.index &&
      (candidate.nextRequestIndex === undefined || event.index < candidate.nextRequestIndex) &&
      (event.kind !== 'alert' || !event.version || !candidate.version ||
        candidate.version === event.version || /\b(?:ENDED|COMPLETED|FAILED|ABORTED|CANCELLED)\b/.test(event.title))).at(-1);
    if (!session) continue;
    if (event.kind === 'alert') {
      if (event.eventTime && !associations.has(key)) associations.set(key,session);
      const existing = session.alerts.find(alert => alert.key === key);
      if (existing) {
        if (Number.isSafeInteger(event.id) && event.id > 0) existing.id = event.id;
        if (event.raw && !existing.rawRecords.includes(event.raw)) {
          existing.rawRecords.push(event.raw);
          existing.rawLineNumbers.push(event.lineNumber);
        }
      } else session.alerts.push({...event, key, rawRecords:event.raw ? [event.raw] : [], rawLineNumbers:event.raw ? [event.lineNumber] : []});
      if (!session.target && event.target) session.target = event.target;
      if (!session.version && event.version && /\bSTARTED\b/.test(event.title)) session.version = event.version;
    } else if (!session.reboots.some(reboot => reboot.timestamp === event.timestamp && reboot.message === event.message)) {
      const transferEnd = session.stageTimes['CM to Device']?.endedAt;
      const times = otaChartTimes([{timestamp:transferEnd},{timestamp:event.timestamp}]);
      const decoded = decodeOtaNodeStatus(event.nodeStatus ?? event.message.match(/\bNode status:\s*(0x[0-9a-f]+|\d+)\b/i)?.[1]);
      const code = event.message.match(/\bNODE_STATUS_VALUE_FW_OTA_\w+/)?.[0] || decoded?.code || '';
      if (/\bFIRMWARE_OTA\b/i.test(event.message) || code || (times.every(time => time !== null) && times[1] >= times[0])) {
        const target = resolveOtaFirmwareType(session.target);
        const communicationFirmware = target ? target.ordinal === 10 || target.ordinal === 18 :
          /^(?:IDROCOM|IDROCOMM|CONNECT_MODULE|CONNECTMODULE)$/i.test(session.target);
        const secondary = session.kind !== 'sequence' && decoded?.type !== 'Sequence OTA' && !event.pcn && communicationFirmware &&
          event.deviceTypeCode !== 10 && event.deviceType !== 'FIRMWARE_DEVICE_CONNECT_MODULE' && event.secondaryFirmwareVersion;
        session.reboots.push({...event, decodedStatus:decoded, code,
          firmwareVersion:secondary || event.firmwareVersion || event.message.match(/\bmaster_fw_ver:\s*([\d.]+)/)?.[1] || ''});
      }
    }
  }
  for (const session of sessions) {
    const allAlerts = session.alerts;
    session.alerts = allAlerts.filter(alert => Number.isSafeInteger(alert.id) && alert.id > 0);
    for (const alert of allAlerts.filter(alert => /\b(?:FAILED|ABORTED|CANCELLED)\b/i.test(alert.title))) {
      if (!session.errors) session.errors = [];
      session.errors.push({timestamp:alert.timestamp, message:`${alert.title}: ${alert.message}`, lineNumber:alert.lineNumber, rawRecords:alert.rawRecords, rawLineNumbers:alert.rawLineNumbers});
    }
    for (const reboot of session.reboots.filter(event => /\bNODE_STATUS_VALUE_FW_OTA_FAIL_/.test(event.code))) {
      session.errors.push({...reboot, message:reboot.code});
    }
    session.errors.sort((a,b) => (a.lineNumber ?? Infinity) - (b.lineNumber ?? Infinity));
    const completed = allAlerts.find(alert => /\b(?:ENDED|COMPLETED)\b/i.test(alert.title));
    if (completed?.version && session.version && completed.version !== session.version) session.warnings.push(`Ended alert reports version ${completed.version}; requested firmware is ${session.version}. An ended alert alone does not establish a successful installation.`);
    const isSensor = session.isSensor || resolveOtaFirmwareType(session.target)?.isSensor || session.sensors?.length;
    const reboot = !isSensor && session.reboots.find(event => event.code === 'NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL');
    const success = !isSensor && session.statuses?.find(status => /^(?:OTA_SUCCEEDED|SEQ_SUCCEEDED|NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL)$/.test(status.code));
    const serviceSuccess = !isSensor && session.latestEvent && /\[SUCCESSFUL\]|OTA_UPDATE_(?:SUCCESS|COMPLETED)/.test(session.latestEvent.message) ? session.latestEvent : null;
    const sensorSuccess = session.sensorDoneAt && session.sensors?.length && session.sensors.every(sensor => sensor.state === 'SERVER_OTA_STATE_SERVER_UPDATE_PASS') ? {timestamp:session.sensorDoneAt} : null;
    const end = completed || success || reboot || serviceSuccess || sensorSuccess;
    session.completionEvidence = end;
    session.endedAt = end?.timestamp || '';
    session.endSource = completed ? completed.id > 0 ? `Firmware OTA alert #${completed.id}` : 'Unpersisted firmware OTA ended alert' :
      success ? success.code : reboot ? 'OTA-success reboot message' : serviceSuccess ? 'OTA service completion' : sensorSuccess ? 'All reported target sensors passed' : '';
    const failure = session.errors?.[0];
    const positive = success || reboot || serviceSuccess || sensorSuccess;
    session.outcome = failure && positive ? 'Conflicting evidence' : failure ? 'Failed' : positive ? 'Completed' :
      completed ? 'Ended (unverified)' : 'Not recorded';
    if (failure && positive) session.warnings.push('OTA service/failure evidence conflicts with successful node status or completion evidence. Review the recorded versions and raw records; success is not assumed.');
    const firmwareReboot = session.reboots.filter(event => event.firmwareVersion && event.nodeStatus !== undefined).at(-1) ||
      session.reboots.filter(event => event.firmwareVersion).at(-1);
    if (firmwareReboot && !isSensor && session.kind !== 'sequence') session.reportedFirmware = firmwareReboot.firmwareVersion;
    if (firmwareReboot && !isSensor && session.kind !== 'sequence' && session.version && firmwareReboot.firmwareVersion !== session.version) {
      session.warnings.push(`Reboot reports firmware ${firmwareReboot.firmwareVersion}; requested firmware is ${session.version}.`);
      if (positive) session.outcome = 'Conflicting evidence';
    }
    for (const sensor of session.sensors || []) {
      if (sensor.state === 'SERVER_OTA_STATE_SERVER_UPDATE_PASS' && session.version && sensor.version !== session.version) {
        session.warnings.push(`Sensor ${sensor.address} reports firmware ${sensor.version}; requested firmware is ${session.version}.`);
        session.outcome = 'Conflicting evidence';
      }
    }
    if (failure && !session.endedAt) {
      session.endedAt = failure.timestamp;
      session.endSource = 'Recorded OTA failure';
    }
    if (session.nextRequestAt && !session.endedAt) session.warnings.push(`A newer OTA request/device transfer starts at ${session.nextRequestAt}; this attempt has no recorded completion.`);
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDurationMs(ms) {
  if (isNaN(ms) || ms < 0) return 'N/A';
  const totalSeconds = Math.round(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}s`;
  return `${minutes}m ${seconds}s`;
}

function setupRebootChartTooltip(svg) {
  const container = svg.parentElement;
  const tooltip = container.querySelector('.reboot-chart-tooltip');
  if (!tooltip) return;
  const hide = () => { tooltip.hidden = true; };
  const show = (target, clientX, clientY) => {
    const text = target?.getAttribute('data-tooltip');
    if (!text) { hide(); return; }
    tooltip.textContent = text;
    tooltip.hidden = false;
    const rect = container.getBoundingClientRect();
    const x = clientX - rect.left + 12;
    const y = clientY - rect.top + 12;
    tooltip.style.left = `${Math.max(0, Math.min(x, container.clientWidth - tooltip.offsetWidth))}px`;
    tooltip.style.top = `${Math.max(0, Math.min(y, container.clientHeight - tooltip.offsetHeight))}px`;
  };
  if (svg.rebootTooltipHandlers) {
    for (const [type, handler] of Object.entries(svg.rebootTooltipHandlers)) svg.removeEventListener(type, handler);
  }
  svg.rebootTooltipHandlers = {
    pointermove: event => show(event.target, event.clientX, event.clientY),
    pointerdown: event => show(event.target, event.clientX, event.clientY),
    pointerleave: hide,
    focusin: event => {
      const rect = event.target.getBoundingClientRect();
      show(event.target, rect.left + rect.width / 2, rect.top + rect.height / 2);
    },
    focusout: hide
  };
  for (const [type, handler] of Object.entries(svg.rebootTooltipHandlers)) svg.addEventListener(type, handler);
}
function showToast(message) { root.OtaUiNotice(message); }
function openModal(title, body, copy) { root.OtaUiModal(title, body, copy); }
function getOtaTimestampEvidence(session, timestamp) {
  const records = [
    ...(session.startEvidence || []), ...(session.history || []),
    ...Object.values(session.stageTimes || {}).flatMap(time => [time.startEvidence,time.endEvidence,time.lastEvidence]),
    session.deviceStatus, session.completionEvidence, ...(session.metadata || []), ...(session.alerts || []),
    ...(session.reboots || []), ...(session.errors || []), ...(session.statuses || []),
    ...(session.sensors || [])
  ].filter(Boolean);
  const lines = new Map();
  for (const record of records) {
    const raw = record.rawRecords || (record.raw ? [record.raw] : []);
    const numbers = record.rawLineNumbers || [record.lineNumber];
    raw.forEach((line,index) => {
      if (line.includes(timestamp)) lines.set(numbers[index] ?? line,{raw:line,lineNumber:numbers[index]});
    });
  }
  const selected = [...lines.values()].sort((a,b) => (a.lineNumber ?? Infinity) - (b.lineNumber ?? Infinity));
  return {rawRecords:selected.map(record => record.raw),rawLineNumbers:selected.map(record => record.lineNumber)};
}

function otaTimestampWithRaw(value, session, logIndex, sessionIndex) {
  const evidence = value && getOtaTimestampEvidence(session,value);
  return `${evidence?.rawRecords?.length ? otaRawButton(logIndex,sessionIndex,'timestamp',value) + ' ' : ''}${formatOtaTimestamp(value)}`;
}

function formatOtaTimestamp(value) {
  return value ? `<span class="ota-timestamp" style="color:var(--accent-primary); font-weight:600;">${escapeHtml(value)}</span>` : 'Not recorded';
}

function renderOtaMetadata(session, logIndex, sessionIndex) {
  if (!session.metadata?.length) return '';
  const rows = (value, path = '') => Object.entries(value).map(([key,item]) => {
    const name = path ? `${path}.${key}` : key;
    if (item !== null && typeof item === 'object' && !Array.isArray(item)) return rows(item,name);
    let text = typeof item === 'object' ? JSON.stringify(item) : String(item);
    if (key === 'name') text = decodeOtaMetadataName(item);
    if (/signature/i.test(key) && Array.isArray(item)) {
      const valid = item.every(byte => Number.isInteger(byte) && byte >= -128 && byte <= 255);
      text = valid ? `Hex: ${item.map(byte => (byte & 255).toString(16).padStart(2,'0').toUpperCase()).join(' ')}\nSigned decimal: ${item.map(byte => (byte & 255) > 127 ? (byte & 255) - 256 : byte).join(', ')}\nRecorded: ${JSON.stringify(item)}` : `Invalid signature byte values: ${JSON.stringify(item)}`;
    }
    return `<tr><td>${escapeHtml(name)}</td><td style="white-space:pre-wrap; overflow-wrap:anywhere;">${escapeHtml(text)}</td></tr>`;
  }).join('');
  const header = (metadata,index) => `${otaRawButton(logIndex,sessionIndex,'metadata',index).replace('onclick="', 'onclick="event.stopPropagation(); event.preventDefault(); ')} ${formatOtaTimestamp(metadata.timestamp)}`;
  const body = metadata => metadata.error ? `<div>${escapeHtml(metadata.error)}</div>` : `<table class="data-table" style="table-layout:fixed;"><thead><tr><th>Field</th><th>Value</th></tr></thead><tbody>${rows(metadata.data)}</tbody></table>`;
  return `<details style="margin-top:12px;"><summary><strong>${session.kind === 'sequence' ? 'Sequence' : 'Firmware'} metadata</strong> &bull; ${session.metadata.length} recorded message(s)${session.metadata.length === 1 ? ` &bull; ${header(session.metadata[0],0)}` : ''}</summary>${session.metadata.length === 1 ? body(session.metadata[0]) : session.metadata.map((metadata,index) =>
    `<details style="margin-top:8px;"><summary>Message ${index + 1} &bull; ${header(metadata,index)}</summary>${body(metadata)}</details>`).join('')}</details>`;
}

function decodeOtaNodeStatus(value) {
  if (typeof value === 'string' && !/^(?:0x[0-9a-f]+|\d+)$/i.test(value.trim())) return null;
  const numeric = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isInteger(numeric) || numeric < 0 || numeric > 255) return null;
  const type = numeric & 7, result = numeric >>> 3;
  if (type !== 1 && type !== 3) return null;
  const suffix = type === 3 && result >= 1 && result <= 3 ? null :
    ['SUCCESSFUL','FAIL_REBOOT_INTERRUPTION','FAIL_NOT_FOR_ME_DEV_TYPE','FAIL_NOT_FOR_ME_FW_VERSION','FAIL_IMAGE_SIZE','FAIL_EXT_FLASH_ERROR','FAIL_IMAGE_VERIFICATION','FAIL_INACTIVITY_TIMEOUT'][result];
  return {numeric, type:type === 3 ? 'Sequence OTA' : 'Firmware OTA', code:suffix ? `NODE_STATUS_VALUE_FW_OTA_${suffix}` : 'UNKNOWN_NODE_STATUS',
    success:result === 0, failed:result >= 1 && result <= 7 && (type !== 3 || result >= 4)};
}

function attachOtaLifecycle(sessions, events) {
  const associations = new Map();
  for (const session of sessions) {
    session.alerts = [];
    session.reboots = [];
    session.endedAt = '';
    session.warnings = [];
  }
  for (const event of events) {
    if (!event.address) continue;
    const key = `${event.title}|${event.address}|${event.version}|${event.eventTime}`;
    let session = event.kind === 'alert' && event.eventTime ? associations.get(key) : null;
    const nodeStatus = event.kind === 'reboot' ? decodeOtaNodeStatus(event.nodeStatus ?? event.message.match(/\bNode status:\s*(0x[0-9a-f]+|\d+)\b/i)?.[1]) : null;
    const rebootType = nodeStatus?.type || (/\bSEQUENCE_OTA\b/.test(event.message) ? 'Sequence OTA' : /\bFIRMWARE_OTA\b/.test(event.message) ? 'Firmware OTA' : '');
    const alertTarget = event.kind === 'alert' && resolveOtaFirmwareType(event.target,'sensor');
    if (!session) session = sessions.filter(candidate => candidate.address === event.address &&
      (!rebootType || (candidate.kind === 'sequence') === (rebootType === 'Sequence OTA')) &&
      (event.kind !== 'reboot' || !(candidate.isSensor || resolveOtaFirmwareType(candidate.target)?.isSensor)) &&
      (!alertTarget || resolveOtaFirmwareType(candidate.target)?.enumConst === alertTarget.enumConst) &&
      (event.serverId === undefined || event.serverId === null || candidate.serverId === null || candidate.serverId === undefined || Number(event.serverId) === Number(candidate.serverId)) &&
      (event.kind !== 'alert' || (candidate.kind === 'sequence') === /^SEQUENCE/.test(event.title)) &&
      candidate.startIndex <= event.index &&
      (candidate.nextRequestIndex === undefined || event.index < candidate.nextRequestIndex) &&
      (event.kind !== 'alert' || !event.version || !candidate.version ||
        candidate.version === event.version || /\b(?:ENDED|COMPLETED|FAILED|ABORTED|CANCELLED)\b/.test(event.title))).at(-1);
    if (!session) continue;
    if (event.kind === 'alert') {
      if (event.eventTime && !associations.has(key)) associations.set(key,session);
      const existing = session.alerts.find(alert => alert.key === key);
      if (existing) {
        if (Number.isSafeInteger(event.id) && event.id > 0) existing.id = event.id;
        if (event.raw && !existing.rawRecords.includes(event.raw)) {
          existing.rawRecords.push(event.raw);
          existing.rawLineNumbers.push(event.lineNumber);
        }
      } else session.alerts.push({...event, key, rawRecords:event.raw ? [event.raw] : [], rawLineNumbers:event.raw ? [event.lineNumber] : []});
      if (!session.target && event.target) session.target = event.target;
      if (!session.version && event.version && /\bSTARTED\b/.test(event.title)) session.version = event.version;
    } else if (!session.reboots.some(reboot => reboot.timestamp === event.timestamp && reboot.message === event.message)) {
      const transferEnd = session.stageTimes['CM to Device']?.endedAt;
      const times = otaChartTimes([{timestamp:transferEnd},{timestamp:event.timestamp}]);
      const decoded = decodeOtaNodeStatus(event.nodeStatus ?? event.message.match(/\bNode status:\s*(0x[0-9a-f]+|\d+)\b/i)?.[1]);
      const code = event.message.match(/\bNODE_STATUS_VALUE_FW_OTA_\w+/)?.[0] || decoded?.code || '';
      if (/\bFIRMWARE_OTA\b/i.test(event.message) || code || (times.every(time => time !== null) && times[1] >= times[0])) {
        const target = resolveOtaFirmwareType(session.target);
        const communicationFirmware = target ? target.ordinal === 10 || target.ordinal === 18 :
          /^(?:IDROCOM|IDROCOMM|CONNECT_MODULE|CONNECTMODULE)$/i.test(session.target);
        const secondary = session.kind !== 'sequence' && decoded?.type !== 'Sequence OTA' && !event.pcn && communicationFirmware &&
          event.deviceTypeCode !== 10 && event.deviceType !== 'FIRMWARE_DEVICE_CONNECT_MODULE' && event.secondaryFirmwareVersion;
        session.reboots.push({...event, decodedStatus:decoded, code,
          firmwareVersion:secondary || event.firmwareVersion || event.message.match(/\bmaster_fw_ver:\s*([\d.]+)/)?.[1] || ''});
      }
    }
  }
  for (const session of sessions) {
    const allAlerts = session.alerts;
    session.alerts = allAlerts.filter(alert => Number.isSafeInteger(alert.id) && alert.id > 0);
    for (const alert of allAlerts.filter(alert => /\b(?:FAILED|ABORTED|CANCELLED)\b/i.test(alert.title))) {
      if (!session.errors) session.errors = [];
      session.errors.push({timestamp:alert.timestamp, message:`${alert.title}: ${alert.message}`, lineNumber:alert.lineNumber, rawRecords:alert.rawRecords, rawLineNumbers:alert.rawLineNumbers});
    }
    for (const reboot of session.reboots.filter(event => /\bNODE_STATUS_VALUE_FW_OTA_FAIL_/.test(event.code))) {
      session.errors.push({...reboot, message:reboot.code});
    }
    session.errors.sort((a,b) => (a.lineNumber ?? Infinity) - (b.lineNumber ?? Infinity));
    const completed = allAlerts.find(alert => /\b(?:ENDED|COMPLETED)\b/i.test(alert.title));
    if (completed?.version && session.version && completed.version !== session.version) session.warnings.push(`Ended alert reports version ${completed.version}; requested firmware is ${session.version}. An ended alert alone does not establish a successful installation.`);
    const isSensor = session.isSensor || resolveOtaFirmwareType(session.target)?.isSensor || session.sensors?.length;
    const reboot = !isSensor && session.reboots.find(event => event.code === 'NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL');
    const success = !isSensor && session.statuses?.find(status => /^(?:OTA_SUCCEEDED|SEQ_SUCCEEDED|NODE_STATUS_VALUE_FW_OTA_SUCCESSFUL)$/.test(status.code));
    const serviceSuccess = !isSensor && session.latestEvent && /\[SUCCESSFUL\]|OTA_UPDATE_(?:SUCCESS|COMPLETED)/.test(session.latestEvent.message) ? session.latestEvent : null;
    const sensorSuccess = session.sensorDoneAt && session.sensors?.length && session.sensors.every(sensor => sensor.state === 'SERVER_OTA_STATE_SERVER_UPDATE_PASS') ? {timestamp:session.sensorDoneAt} : null;
    const end = completed || success || reboot || serviceSuccess || sensorSuccess;
    session.completionEvidence = end;
    session.endedAt = end?.timestamp || '';
    session.endSource = completed ? completed.id > 0 ? `Firmware OTA alert #${completed.id}` : 'Unpersisted firmware OTA ended alert' :
      success ? success.code : reboot ? 'OTA-success reboot message' : serviceSuccess ? 'OTA service completion' : sensorSuccess ? 'All reported target sensors passed' : '';
    const failure = session.errors?.[0];
    const positive = success || reboot || serviceSuccess || sensorSuccess;
    session.outcome = failure && positive ? 'Conflicting evidence' : failure ? 'Failed' : positive ? 'Completed' :
      completed ? 'Ended (unverified)' : 'Not recorded';
    if (failure && positive) session.warnings.push('OTA service/failure evidence conflicts with successful node status or completion evidence. Review the recorded versions and raw records; success is not assumed.');
    const firmwareReboot = session.reboots.filter(event => event.firmwareVersion && event.nodeStatus !== undefined).at(-1) ||
      session.reboots.filter(event => event.firmwareVersion).at(-1);
    if (firmwareReboot && !isSensor && session.kind !== 'sequence') session.reportedFirmware = firmwareReboot.firmwareVersion;
    if (firmwareReboot && !isSensor && session.kind !== 'sequence' && session.version && firmwareReboot.firmwareVersion !== session.version) {
      session.warnings.push(`Reboot reports firmware ${firmwareReboot.firmwareVersion}; requested firmware is ${session.version}.`);
      if (positive) session.outcome = 'Conflicting evidence';
    }
    for (const sensor of session.sensors || []) {
      if (sensor.state === 'SERVER_OTA_STATE_SERVER_UPDATE_PASS' && session.version && sensor.version !== session.version) {
        session.warnings.push(`Sensor ${sensor.address} reports firmware ${sensor.version}; requested firmware is ${session.version}.`);
        session.outcome = 'Conflicting evidence';
      }
    }
    if (failure && !session.endedAt) {
      session.endedAt = failure.timestamp;
      session.endSource = 'Recorded OTA failure';
    }
    if (session.nextRequestAt && !session.endedAt) session.warnings.push(`A newer OTA request/device transfer starts at ${session.nextRequestAt}; this attempt has no recorded completion.`);
  }
}

function otaElapsed(start, end) {
  if (!start || !end) return 'Not available';
  const times = otaChartTimes([{timestamp:start},{timestamp:end}]);
  if (times.some(time => time === null) || times[1] < times[0]) return 'Not available';
  const seconds = Math.round((times[1] - times[0]) / 1000);
  return seconds >= 3600 ? `${Math.floor(seconds / 3600)}h ${Math.floor(seconds % 3600 / 60)}m ${seconds % 60}s` : formatDurationMs(times[1] - times[0]);
}

function openOtaAlertRaw(logIndex, sessionIndex, kind, eventIndex) {
  const log = getOtaWorkspaceLogs()[logIndex];
  const session = log?.progress?.sessions?.length ? log.progress.sessions[sessionIndex] : log?.progress;
  const event = kind === 'reset' ? log?.progress?.resetAlerts?.[eventIndex] : kind === 'sensorInfoFirst' ? log?.progress?.sensorInfo?.[sessionIndex]?.observations?.[eventIndex]?.firstEvidence : kind === 'timestamp' ? getOtaTimestampEvidence(session,eventIndex) : kind === 'start' ? {rawRecords:session?.startEvidence?.flatMap(record => record.rawRecords || [record.raw]),rawLineNumbers:session?.startEvidence?.flatMap(record => record.rawLineNumbers || [record.lineNumber])} : kind === 'sensorInfo' ? log?.progress?.sensorInfo?.[sessionIndex]?.observations?.[eventIndex] : kind === 'alert' ? session?.alerts?.[eventIndex] : kind === 'reboot' ? session?.reboots?.[eventIndex] : kind === 'metadata' ? session?.metadata?.[eventIndex] : kind === 'error' ? session?.errors?.[eventIndex] : kind === 'status' ? session?.statuses?.[eventIndex] : kind === 'sensor' ? session?.sensors?.[eventIndex] : null;
  const raw = event?.rawRecords?.join('\n') || event?.raw;
  if (!raw) {
    showToast('Original Android logcat text is not available for this alert.', 'warning');
    return;
  }
  const records = event.rawRecords?.length ? event.rawRecords : [raw];
  const numbers = (event.rawLineNumbers?.length ? event.rawLineNumbers : [event.lineNumber]).filter(Number.isSafeInteger);
  const firstLine = numbers.length ? Math.min(...numbers) : null;
  const lastLine = numbers.length ? Math.max(...numbers) : null;
  const lineLabel = firstLine === null ? 'Source lines not available' : firstLine === lastLine ? `Line ${firstLine}` : `Lines ${firstLine} to ${lastLine}`;
  openModal(`Raw Android logcat: ${escapeHtml(kind === 'reset' ? event.title : kind === 'timestamp' ? eventIndex : kind === 'start' ? 'OTA start / download' : kind === 'sensorInfoFirst' ? 'Sensor Info: first observation' : kind === 'sensorInfo' ? `Sensor Info: ${event.sensorAddress}` : kind === 'alert' ? `${event.title} #${event.id}` : kind === 'metadata' ? `${session.kind === 'sequence' ? 'Sequence' : 'Firmware'} metadata` : kind === 'error' ? 'OTA error' : kind === 'status' ? event.code : kind === 'sensor' ? `Sensor ${event.address}` : 'Reboot Alert')}`,
    `<div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap; margin-bottom:8px;">
      <div>Source: ${escapeHtml(log.name)} &bull; ${lineLabel}${numbers.length > 1 && lastLine - firstLine + 1 !== numbers.length ? ' (selected records; intervening lines omitted)' : ''}</div></div>
      <div style="overflow-x:auto; max-width:100%;"><pre id="otaRawLogcatText" style="white-space:pre; overflow-wrap:normal; font-family:var(--font-mono); margin:0;">${escapeHtml(records.join('\n')).replace(/^([ \t]*)((?:\d{4}-)?\d{2}-\d{2}[ \t]+\d{2}:\d{2}:\d{2}(?:\.\d+)?)/gm,'$1<strong class="ota-timestamp" style="color:var(--accent-primary);">$2</strong>')}</pre></div>`, raw);
}

function setOtaRawWrap(wrap, persist = true) {
  const text = document.getElementById('otaRawLogcatText');
  if (!text) return;
  text.style.whiteSpace = wrap ? 'pre-wrap' : 'pre';
  text.style.overflowWrap = wrap ? 'anywhere' : 'normal';
  if (persist) {
    try { localStorage.setItem('75f_ccu_logcat_wrap', String(wrap)); }
    catch (error) { showToast(`Could not save logcat wrap preference: ${error.message}`, 'warning'); }
  }
}

function otaRawButton(logIndex, sessionIndex, kind, index) {
  return `<button type="button" class="btn btn-outline btn-sm" style="padding:4px 6px; vertical-align:middle;" onclick="openOtaAlertRaw(${logIndex}, ${sessionIndex}, '${kind}', ${typeof index === 'string' ? escapeHtml(JSON.stringify(index)) : index})" aria-label="View original Android logcat text" title="View raw logcat text"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6M8 13h8M8 17h6"/></svg></button>`;
}

function renderOtaTiming(session, logIndex = 0, sessionIndex = 0) {
  const rawButton = (kind, index) => otaRawButton(logIndex,sessionIndex,kind,index);
  const timeline = [
    ...(session.alerts || []).map((event,index) => ({event,index,kind:'alert'})),
    ...(session.reboots || []).map((event,index) => ({event,index,kind:'reboot'}))
  ].sort((a,b) => (a.event.lineNumber ?? Infinity) - (b.event.lineNumber ?? Infinity));
  const times = otaChartTimes(timeline.map(({event}) => event));
  const ordered = timeline.map((entry,index) => ({...entry,time:times[index],order:index}))
    .sort((a,b) => times.every(time => time !== null) ? a.time - b.time || a.order - b.order : a.order - b.order);
  const sensorAttempt = session.isSensor || resolveOtaFirmwareType(session.target)?.isSensor || session.sensors?.length;
  return `<div style="margin-top:12px; overflow-wrap:anywhere;"><strong>Transfer progress and OTA timing</strong>
    <div>Start: ${otaTimestampWithRaw(session.startedAt, session, logIndex, sessionIndex)} &bull; End: ${otaTimestampWithRaw(session.endedAt, session, logIndex, sessionIndex)}</div>
    <div>Total time: ${escapeHtml(otaElapsed(session.startedAt,session.endedAt))}${session.endSource ? ` &bull; ${escapeHtml(session.endSource)}` : ' — completion not recorded'}</div>
    <div style="overflow-x:auto;"><table class="data-table" style="width:100%; margin-top:8px;"><thead><tr><th>Transfer</th><th>Progress</th><th>Packets</th><th>Last recorded</th><th>Reported status</th><th>Start</th><th>End</th><th>Time taken</th></tr></thead><tbody>
    ${['CCU to CM','CM to Device',...(sensorAttempt || session.stageTimes?.['Device to Sensor'] ? ['Device to Sensor'] : []),...(session.history?.some(sample => sample.stage === 'Unclassified') ? ['Unclassified'] : [])].map(stage => {
      const time = session.stageTimes?.[stage];
      const last = session.history?.filter(sample => sample.stage === stage).at(-1);
      const status = stage === 'CM to Device' ? session.deviceStatus : null;
      const sensor = stage === 'Device to Sensor';
      const progress = sensor ? session.sensors?.length ? 'Per-sensor status below' : 'Not recorded' :
        last ? `${Math.round(last.percent * 100) / 100}%` : time?.cached ? 'Cached firmware copy available' :
        sensorAttempt && stage === 'CM to Device' && time?.endedAt ? 'Image received by device' : 'Not recorded';
      return `<tr><td>${stage}</td><td>${progress}</td><td>${sensor ? 'Per-sensor packet counts' : last ? `${Number(last.current)} / ${Number(last.total)}` : 'Not recorded'}</td><td>${otaTimestampWithRaw(last?.timestamp || time?.lastAt, session, logIndex, sessionIndex)}</td><td>${sensor ? escapeHtml(session.sensorNodeState || 'Not recorded') : status ? `State ${escapeHtml(status.state)}, Data ${escapeHtml(status.data)}${status.stateName ? ` (${escapeHtml(status.stateName)})` : ''}<div style="color:var(--text-muted);">${otaTimestampWithRaw(status.timestamp, session, logIndex, sessionIndex)}</div>` : 'Not recorded'}</td><td>${otaTimestampWithRaw(time?.startedAt, session, logIndex, sessionIndex)}</td><td>${otaTimestampWithRaw(time?.endedAt, session, logIndex, sessionIndex)}</td><td>${escapeHtml(otaElapsed(time?.startedAt,time?.endedAt))}${time && !time.endedAt ? ` (observed ${escapeHtml(otaElapsed(time.startedAt,time.lastAt))}; completion not recorded)` : ''}</td></tr>`;
    }).join('')}</tbody></table></div>
    <details style="margin-top:8px;"><summary>Supporting OTA evidence</summary>
    ${ordered.length ? `<div style="margin-top:8px;"><strong>OTA timeline</strong><div style="overflow-x:auto;"><table class="data-table" style="table-layout:fixed; width:100%; min-width:720px;"><thead><tr><th style="width:210px;">Timestamp</th><th style="width:25%;">Event</th><th style="width:100px;">Source line</th><th>Message</th></tr></thead><tbody>${ordered.map(({event,index,kind}) => `<tr><td style="white-space:nowrap;">${rawButton(kind,index)} ${formatOtaTimestamp(event.timestamp)}</td><td style="white-space:normal; overflow-wrap:anywhere;">${kind === 'alert' ? `${escapeHtml(event.title)} #${event.id}` : 'Reboot'}</td><td style="white-space:nowrap;">Line ${event.lineNumber ?? 'not available'}</td><td style="white-space:normal; overflow-wrap:anywhere;">${kind === 'reboot' ? `Reboot Alert: ${event.address ? `Node address: ${escapeHtml(event.address)}; ` : ''}${event.serverId !== undefined && event.serverId !== null ? `Slave ID: ${escapeHtml(event.serverId)}; ` : ''}` : ''}${escapeHtml(event.message)}</td></tr>`).join('')}</tbody></table></div></div>` : ''}
    ${session.statuses?.length ? `<details style="margin-top:8px;"><summary>OTA diagnostic status timeline (${session.statuses.length})</summary><div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Timestamp</th><th>Recorded status</th><th>Source line</th></tr></thead><tbody>${session.statuses.map((status,index) => `<tr><td style="white-space:nowrap;">${rawButton('status',index)} ${formatOtaTimestamp(status.timestamp)}</td><td>${escapeHtml(status.message)}${/_PERCENT_COMPLETED_100$/.test(status.code) ? ' (CCU milestone emitted at 99% or above; not proof of installation)' : ''}</td><td>${status.lineNumber}</td></tr>`).join('')}</tbody></table></div></details>` : ''}</details></div>`;
}

function renderSensorTimeline(session, sensor, logs, logIndex, sessionIndex) {
  const events = (sensor.history || []).map(event => ({
    timestamp:event.timestamp,source:'OTA',state:event.state,packet:event.packet,version:event.version,error:event.error,
    raw:otaTimestampWithRaw(event.timestamp,session,logIndex,sessionIndex)
  }));
  const sensorType = sensor.type ? resolveOtaFirmwareType(sensor.type,'sensor') : resolveOtaFirmwareType(sensor.typeCode,'device');
  (logs?.[logIndex]?.progress.sensorInfo || []).forEach((info,sensorIndex) => {
    if (info.address !== session.address || sensorAddressKey(info.sensorAddress) !== sensorAddressKey(sensor.address)) return;
    const infoType = resolveOtaFirmwareType(info.typeCode,'device');
    const expectedType = sensorType?.enumConst || String(sensor.type ?? sensor.typeCode ?? '');
    const recordedType = infoType?.enumConst || String(info.typeCode ?? '');
    if (expectedType && recordedType && expectedType !== recordedType) return;
    (info.observations || []).forEach((record,observationIndex) => events.push({
      timestamp:record.firstSeen || record.lastSeen,source:'Sensor Info (independent)',
      state:formatSensorConnection(record.connection),connection:record.connection,version:record.version,
      serial:record.serialNumber,reports:record.reports,lastSeen:record.lastSeen,
      raw:`${otaRawButton(logIndex,sensorIndex,record.firstSeen ? 'sensorInfoFirst' : 'sensorInfo',observationIndex)} ${formatOtaTimestamp(record.firstSeen || record.lastSeen)}`,
      lastRaw:`${otaRawButton(logIndex,sensorIndex,'sensorInfo',observationIndex)} ${formatOtaTimestamp(record.lastSeen)}`
    }));
  });
  if (!events.length) return '';
  const ordered = events.map(event => ({...event,time:otaChartTimes([{timestamp:session.startedAt},event])[1]}))
    .sort((a,b) => a.time === null || b.time === null ? 0 : a.time - b.time);
  const disconnects = events.filter(event => ['0','2'].includes(String(event.connection))).length;
  return `<details${disconnects ? ' open' : ''} style="margin-top:8px;"><summary>Sensor timeline (${events.length})${disconnects ? ` <span class="sensor-disconnect-notice">&bull; ${disconnects} disconnect observation(s)</span>` : ''}</summary>
    <div>OTA start: ${otaTimestampWithRaw(sensor.startedAt,session,logIndex,sessionIndex)} &bull; End: ${otaTimestampWithRaw(sensor.endedAt,session,logIndex,sessionIndex)} &bull; Time: ${escapeHtml(otaElapsed(sensor.startedAt,sensor.endedAt))}</div>
    <div style="color:var(--text-muted);">Independent reports across the source log, including outside OTA; Sensor Info does not establish OTA success or the cause of an OTA stop.</div>
    <div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Timestamp / raw</th><th>Source</th><th>Status / Connection</th><th>Packet</th><th>Firmware</th><th>Details</th></tr></thead><tbody>${ordered.map(event => `<tr${['0','2'].includes(String(event.connection)) ? ' class="sensor-disconnect-row"' : ''}><td>${event.raw}</td><td>${event.source}</td><td style="white-space:normal; overflow-wrap:anywhere;">${escapeHtml(event.state || 'Not recorded')}</td><td>${event.packet ?? '—'}</td><td>${escapeHtml(event.version || 'Not recorded')}</td><td style="white-space:normal; overflow-wrap:anywhere;">${event.error ? `Error: ${escapeHtml(event.error)}` : ''}${event.serial ? `<div>Serial: ${escapeHtml(event.serial)}</div>` : ''}${event.reports ? `<div>Reports: ${event.reports}</div>` : ''}${event.lastSeen ? `<div>Last seen: ${event.lastRaw}</div>` : ''}</td></tr>`).join('')}</tbody></table></div></details>`;
}

function renderOtaSensorProgress(session, logIndex, sessionIndex, logs = []) {
  const sensors = session.sensors || [];
  const targetType = resolveOtaFirmwareType(session.target);
  const diagnosticTargets = !sensors.length && !session.sensorTargets?.length && !session.isSensor && !targetType?.isSensor ? [] :
    (logs[logIndex]?.progress.sensorInfo || []).filter(info => info.address === session.address &&
      (!targetType?.isSensor || resolveOtaFirmwareType(info.typeCode,'device')?.enumConst === targetType.enumConst))
      .map(info => ({address:info.sensorAddress,typeCode:info.typeCode,...info.observations?.at(-1)}));
  const targets = [...new Map([...(session.sensorTargets || []),...diagnosticTargets].map(target => [sensorAddressKey(target.address),target])).values()]
    .filter(target => !sensors.some(sensor => sensorAddressKey(sensor.address) === sensorAddressKey(target.address)));
  if (!sensors.length && !targets.length) return '';
  return `<div style="margin-top:12px;"><strong>Device to Sensor</strong><div>Host node: ${escapeHtml(session.address)}${session.sensorNodeState ? ` &bull; ${escapeHtml(session.sensorNodeState)}` : ''}</div>
    <table class="data-table"><thead><tr><th>Sensor address</th><th>Type / Serial</th><th>Status</th><th>Last packet</th><th>Firmware</th><th>Error</th><th>Raw</th></tr></thead><tbody>
    ${sensors.map((sensor,index) => `<tr><td>${escapeHtml(formatSensorAddress(sensor.address))}</td><td>${escapeHtml(sensor.type || 'Not recorded')}${sensor.serialNumber ? `<div>Serial: ${escapeHtml(sensor.serialNumber)}</div>` : ''}</td><td>${escapeHtml((sensor.state || 'Not recorded').replace(/^SERVER_OTA_STATE_/,''))}</td><td>${sensor.packet ?? 'Not recorded'}</td><td>${escapeHtml(sensor.version || 'Not recorded')}</td><td>${sensor.state === 'SERVER_OTA_STATE_SERVER_OTA_FAIL' ? escapeHtml(sensor.error || 'Failure reported') : ''}</td><td>${otaRawButton(logIndex,sessionIndex,'sensor',index)}</td></tr>
      <tr><td colspan="7">${renderSensorTimeline(session,sensor,logs,logIndex,sessionIndex)}</td></tr>`).join('')}
    ${targets.map(target => `<tr><td>${escapeHtml(formatSensorAddress(target.address))}</td><td>${escapeHtml(resolveOtaFirmwareType(target.typeCode,'device')?.deviceName || target.typeCode || 'Not recorded')}${target.serialNumber ? `<div>Serial: ${escapeHtml(target.serialNumber)}</div>` : ''}</td><td>OTA status not recorded (address from Sensor Info)</td><td>Not recorded</td><td>${escapeHtml(target.version || 'Not recorded')} (diagnostic)</td><td></td><td>See sensor timeline</td></tr><tr><td colspan="7">${renderSensorTimeline(session,target,logs,logIndex,sessionIndex)}</td></tr>`).join('')}
    </tbody></table><div style="color:var(--text-muted);">Sensor addresses are separate from the host mesh address. Sensor packet counts are reported independently; no percentage is inferred without a sensor packet total.</div></div>`;
}

function renderResetEvents(logs) {
  const entries = (logs || []).flatMap((log,logIndex) =>
    (log.progress.resetAlerts || []).map((event,index) => ({event,index,logIndex,name:log.name})));
  const times = otaChartTimes(entries.map(({event}) => event));
  const ordered = entries.map((entry,index) => ({...entry,time:times[index],order:index}));
  if (times.every(time => time !== null)) ordered.sort((a,b) => a.time - b.time || a.order - b.order);
  return `<div class="card card-body"><strong>Reset Events (${entries.length})</strong><div style="margin:8px 0; color:var(--text-muted);">Independent device reboot and CM reset alerts; these do not establish an OTA attempt or successful installation.</div><div style="overflow-x:auto;"><table class="data-table"><thead><tr><th>Timestamp</th><th>Alert</th><th>ID</th><th>Node address</th><th>Slave ID</th><th>Message</th><th>Source / line</th></tr></thead><tbody>${ordered.map(({event,index,logIndex,name}) => `<tr><td style="white-space:nowrap;">${otaRawButton(logIndex,0,'reset',index)} ${formatOtaTimestamp(event.timestamp)}</td><td>${escapeHtml(event.title)}</td><td>${event.id > 0 ? `#${event.id}` : 'Not persisted'}</td><td>${escapeHtml(event.address || 'Not recorded')}</td><td>${escapeHtml(event.serverId ?? 'Not recorded')}</td><td style="white-space:normal; overflow-wrap:anywhere;">${escapeHtml(event.message)}</td><td>${escapeHtml(name)} &bull; Line ${event.lineNumber}</td></tr>`).join('')}</tbody></table></div></div>`;
}

function formatSensorConnection(value) {
  const states = {'0':'Disconnected','1':'Connected','2':'Disconnect hold'};
  const text = String(value ?? '');
  return Object.hasOwn(states,text) ? `${text} (${states[text]})` : text || 'Not recorded';
}

function renderSensorInfo(logs, host = null, target = '', sourceIndex = null) {
  const targetInfo = resolveOtaFirmwareType(target);
  const sources = (logs || []).map((log,logIndex) => {
    if (sourceIndex !== null && logIndex !== sourceIndex) return '';
    const groups = (log.progress.sensorInfo || []).map((sensor,sensorIndex) => ({sensor,sensorIndex}))
      .filter(({sensor}) => (host === null || sensor.address === host) &&
        (!targetInfo?.isSensor || resolveOtaFirmwareType(sensor.typeCode,'device')?.enumConst === targetInfo.enumConst));
    if (!groups.length) return '';
    const cells = (record,logIndex,sensorIndex,observationIndex) => `<td>${escapeHtml(formatSensorConnection(record.connection))}</td><td>${escapeHtml(record.version ?? 'Not recorded')}</td><td>${escapeHtml(record.serialNumber ?? 'Not recorded')}</td><td>${record.firstSeen ? otaRawButton(logIndex,sensorIndex,'sensorInfoFirst',observationIndex) + ' ' : ''}${formatOtaTimestamp(record.firstSeen)}</td><td style="white-space:nowrap;">${otaRawButton(logIndex,sensorIndex,'sensorInfo',observationIndex)} ${formatOtaTimestamp(record.lastSeen)}</td><td>${record.reports}</td>`;
    return `<div style="overflow-x:auto;"><strong>${escapeHtml(log.name)}</strong><table class="data-table"><thead><tr><th>Host node</th><th>Sensor address</th><th>Hardware type</th><th>Connection (recorded)</th><th>Firmware</th><th>Serial number</th><th>First seen</th><th>Last seen</th><th>Reports</th></tr></thead><tbody>
      ${groups.map(({sensor,sensorIndex}) => {
        const latest = sensor.observations.at(-1);
        const type = resolveOtaFirmwareType(sensor.typeCode,'device');
        const disconnected = record => ['0','2'].includes(String(record.connection));
        const hadDisconnect = sensor.observations.some(disconnected);
        return `<tr${disconnected(latest) ? ' class="sensor-disconnect-row"' : ''}><td>${escapeHtml(sensor.address)}</td><td>${escapeHtml(sensor.sensorAddress)}${hadDisconnect ? '<div class="sensor-disconnect-notice">Disconnect observed</div>' : ''}</td><td>${escapeHtml(type?.deviceName || sensor.typeCode || 'Not recorded')}${sensor.typeCode !== undefined ? ` (${escapeHtml(sensor.typeCode)})` : ''}</td>${cells(latest,logIndex,sensorIndex,sensor.observations.length - 1)}</tr>` +
          (sensor.observations.length > 1 ? `<tr><td colspan="9"><details${hadDisconnect ? ' open' : ''}><summary>Sensor Info history (${sensor.observations.length} recorded states)</summary><table class="data-table"><thead><tr><th>Connection</th><th>Firmware</th><th>Serial number</th><th>First seen</th><th>Last seen</th><th>Reports</th></tr></thead><tbody>${sensor.observations.map((observation,index) => `<tr${disconnected(observation) ? ' class="sensor-disconnect-row"' : ''}>${cells(observation,logIndex,sensorIndex,index)}</tr>`).join('')}</tbody></table></details></td></tr>` : '');
      }).join('')}</tbody></table></div>`;
  }).join('');
  if (!sources) return '';
  return `<div class="card card-body"><strong>Sensor Info diagnostics</strong><div style="color:var(--text-muted); margin:8px 0;">Independent reports across the source log, including outside OTA. Connection values follow SensorState_t: 0 (Disconnected), 1 (Connected), 2 (Disconnect hold: retains values temporarily after disconnection). Diagnostics do not establish OTA success. Missing fields are not inferred.</div>${sources}</div>`;
}

function navigateOtaData(id) {
  const target = document.getElementById(id);
  if (!target) return;
  if (target.tagName === 'DETAILS') target.open = true;
  const nav = document.querySelector('.suite-nav-bar');
  const offset = nav && getComputedStyle(nav).position === 'sticky' ? nav.getBoundingClientRect().height : 0;
  target.focus({preventScroll:true});
  window.scrollTo({top:Math.max(0,window.scrollY + target.getBoundingClientRect().top - offset - 8),behavior:'smooth'});
}

function formatOtaErrorMessage(message) {
  const text = String(message ?? '');
  const parts = text.match(/^((?:\[[^\]\r\n]*\][ \t]*)+)([^\s[][\s\S]*)$/);
  return parts ? `${escapeHtml(parts[1].trimEnd())}<br>${escapeHtml(parts[2])}` : escapeHtml(text);
}

function setOtaDataExpanded(button, expanded) {
  const workspace = button.closest('[data-ota-workspace]');
  if (workspace) workspace.querySelectorAll('details').forEach(section => { section.open = expanded; });
}

function setOtaAttemptExpanded(button, expanded) {
  const attempt = button.closest('details');
  if (!attempt) return;
  attempt.open = expanded;
  attempt.querySelectorAll('details').forEach(section => { section.open = expanded; });
}

function getOtaSummaryAttempts(logs, kind) {
  return (logs || []).flatMap((log, logIndex) => (log.progress.sessions || [log.progress])
    .map((session, index) => ({session, source: log.name, attempt: index + 1, logIndex})))
    .filter(({session}) => (session.kind || 'firmware') === kind);
}

function renderOtaLogProgress(logs, kind = 'firmware') {
  if (!logs?.length) return `<div class="card card-body" style="margin-bottom: 20px;">OTA progress unavailable: no OTA log file loaded.</div>`;
  const summaryId = kind === 'sequence' ? 'otaSequenceSummary' : 'otaSummary';
  const attempts = getOtaSummaryAttempts(logs, kind);
  if (!attempts.length) return '';
  const count = attempts.length;
  const devices = new Set(attempts.map(({session}) => session.address).filter(Boolean));
  const unknown = attempts.filter(({session}) => !session.address).length;
  const completed = attempts.filter(({session}) => session.outcome === 'Completed' || (!session.outcome && session.endedAt)).length;
  const failed = attempts.filter(({session}) => session.outcome === 'Failed').length;
  const conflicting = attempts.filter(({session}) => session.outcome === 'Conflicting evidence').length;
  const hasSensors = attempts.some(({session}) => session.isSensor || session.sensors?.length || resolveOtaFirmwareType(session.target)?.isSensor);
  return `<div data-ota-workspace><div class="card card-body" id="${summaryId}" tabindex="-1" style="margin-bottom: 20px; font-size:13px;">
    <div style="display:flex; justify-content:space-between; align-items:center; gap:12px; flex-wrap:wrap;"><strong>OTA summary &bull; ${devices.size} devices (distinct node addresses) &bull; ${count} OTA attempts tracked</strong>
    <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
    <button type="button" class="btn btn-outline btn-sm" onclick="openOtaProgressChart(-1, 0, '${kind}')" ${attempts.some(({session,logIndex}) => getOtaChartHistory(session,'',logs,logIndex).length) ? '' : 'disabled'}>View all OTA progress</button>
    <button type="button" class="btn btn-outline btn-sm" onclick="setOtaDataExpanded(this,true)">Expand all</button>
    <button type="button" class="btn btn-outline btn-sm" onclick="setOtaDataExpanded(this,false)">Collapse all</button>
    </div></div>
    <div style="margin-top:6px;">${completed} attempts with recorded completion &bull; ${failed} failed attempts${conflicting ? ` &bull; ${conflicting} with conflicting evidence` : ''} &bull; ${attempts.length - completed - failed - conflicting} without recorded completion${unknown ? ` &bull; ${unknown} attempts with unknown node address` : ''}</div>
    <div style="overflow-x:auto; margin-top:8px;"><table class="data-table"><thead><tr><th>Node Addr</th>${hasSensors ? '<th>Sensor Addr</th>' : ''}<th>Device type</th>${kind === 'sequence' ? '<th>Sequence name</th><th>Slave ID</th>' : '<th>Firmware version</th>'}<th>Triggered at (log time)</th><th>Total time taken</th><th>Completion</th><th>Source / attempt</th></tr></thead><tbody>
    ${attempts.map(({session,source,attempt,logIndex}) => `<tr><td>${escapeHtml(session.address || 'Not recorded')}</td>${hasSensors ? `<td>${escapeHtml(otaSensorAddresses(session) || 'Not recorded')}</td>` : ''}<td>${escapeHtml(session.target || 'Not recorded')}</td>${kind === 'sequence' ? `<td>${escapeHtml(session.sequenceName || 'Not recorded')}</td><td>${escapeHtml(session.serverId ?? 'Not recorded')}</td>` : `<td>${escapeHtml(session.version || 'Not recorded')}${session.reportedFirmware ? `<div>Reboot: ${escapeHtml(session.reportedFirmware)}</div>` : ''}</td>`}<td style="white-space:nowrap;">${otaTimestampWithRaw(session.startedAt, session, logIndex, attempt - 1)}</td><td>${escapeHtml(otaElapsed(session.startedAt,session.endedAt))}</td><td><div class="ota-summary-completion">${escapeHtml(session.outcome || (session.endedAt ? 'Recorded' : 'Not recorded'))}${session.errors?.length ? `<div>${formatOtaErrorMessage(session.errors[0].code || session.errors[0].message)}</div>` : ''}</div></td><td><a href="#otaAttempt-${logIndex}-${attempt - 1}" onclick="navigateOtaData('otaAttempt-${logIndex}-${attempt - 1}'); return false;" style="color:var(--accent-primary);">${escapeHtml(source)} &bull; ${attempt}</a></td></tr>`).join('')}
    </tbody></table></div></div>` + logs.map((log, index) => {
    const sessions = log.progress.sessions?.length ? log.progress.sessions : [log.progress];
    return sessions.map((result, sessionIndex) => {
    if ((result.kind || 'firmware') !== kind) return '';
    const sensorAttempt = result.isSensor || resolveOtaFirmwareType(result.target)?.isSensor || result.sensors?.length;
    const sensorInfoMarkup = kind === 'firmware' && result.address && !sensorAttempt && !result.sensorTargets?.length ? renderSensorInfo(logs,result.address,result.target,index) : '';
    const details = [result.target && `Device: ${result.target}`, result.version && `${kind === 'sequence' ? 'Sequence ID' : 'Version'}: ${result.version}`, result.sequenceName && `Sequence: ${result.sequenceName}`, result.address && `${sensorAttempt ? 'Host node' : 'Node'}: ${result.address}`, sensorAttempt && `Sensor addresses: ${otaSensorAddresses(result) || 'Not recorded'}`, result.serverId !== undefined && result.serverId !== null && `Server: ${result.serverId}`].filter(Boolean).map(escapeHtml).join(' &bull; ');
    return `<details open class="card card-body" id="otaAttempt-${index}-${sessionIndex}" tabindex="-1" style="margin-bottom: 20px; font-size:13px; font-family:inherit;">
      <summary><span style="display:inline-flex; width:calc(100% - 20px); align-items:center; gap:12px; vertical-align:middle;">
        <strong style="min-width:0; overflow-wrap:anywhere;">OTA attempt ${sessionIndex + 1} &mdash; ${escapeHtml(log.name)}</strong>
        <span class="ota-attempt-actions" style="display:inline-flex; gap:8px; align-items:center; margin-left:auto; flex-shrink:0; white-space:nowrap;">
          <button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation(); event.preventDefault(); setOtaAttemptExpanded(this,true)">Expand</button>
          <button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation(); event.preventDefault(); setOtaAttemptExpanded(this,false)">Collapse</button>
          <a class="btn btn-outline btn-sm" href="#${summaryId}" onclick="event.stopPropagation(); event.preventDefault(); navigateOtaData('${summaryId}'); return false;">Top</a>
          <button type="button" class="btn btn-outline btn-sm" onclick="event.stopPropagation(); event.preventDefault(); openOtaProgressChart(${index}, ${sessionIndex})" aria-label="View OTA progress graph" title="View OTA progress graph" ${getOtaChartHistory(result,'',logs,index).length ? '' : 'disabled'}><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M3 3v18h18M6 16l5-5 4 3 6-8"/></svg></button>
        </span></span></summary>
      ${result.startedAt ? `<div>Started: ${result.startEvidence?.length ? otaRawButton(index,sessionIndex,'start',0) + ' ' + formatOtaTimestamp(result.startedAt) : otaTimestampWithRaw(result.startedAt,result,index,sessionIndex)}</div>` : ''}
      ${details ? `<div style="margin-top: 6px;">${details}</div>` : ''}
      ${renderOtaMetadata(result, index, sessionIndex)}
      ${result.warnings?.length ? `<div role="note" style="margin-top:12px;"><strong>${escapeHtml(result.outcome)}</strong>${result.warnings.map(warning => `<div>${escapeHtml(warning)}</div>`).join('')}</div>` : ''}
      ${renderOtaTiming(result, index, sessionIndex)}
      ${result.packet && !result.packet.valid ? `<div role="note">Invalid or incomplete packet counters (current: ${escapeHtml(result.packet.current || 'missing')}, total: ${escapeHtml(result.packet.total || 'missing')}).</div>` : ''}
      ${renderOtaSensorProgress(result, index, sessionIndex, logs)}
      ${sensorInfoMarkup ? `<details style="margin-top:12px;"><summary>Related Sensor Info (independent diagnostics)</summary>${sensorInfoMarkup}</details>` : ''}
      ${result.errors?.length ? `<div style="margin-top:12px;"><strong>${result.outcome === 'Failed' ? 'OTA failed' : 'Recorded OTA errors'}</strong>
        <table class="data-table"><thead><tr><th>Timestamp</th><th>Error / reason</th><th>Source line</th></tr></thead><tbody>
        ${result.errors.map((error,errorIndex) => `<tr><td style="white-space:nowrap;">${otaRawButton(index,sessionIndex,'error',errorIndex)} ${formatOtaTimestamp(error.timestamp)}</td><td style="overflow-wrap:anywhere;">${formatOtaErrorMessage(error.message)}</td><td>${error.lineNumber}</td></tr>`).join('')}</tbody></table></div>` : ''}
      <div style="color: var(--text-muted); margin-top: 6px;">Recorded log evidence; this may not reflect the current live OTA state.</div>
    </details>`;
    }).join('') + '</div>';
  }).join('');
}

function otaChartTimes(history) {
  let year = 2000, previous = null;
  return history.map(sample => {
    const match = sample.timestamp?.match(/^(?:(\d{4})-)?(\d{2})-(\d{2})\s+(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?$/);
    if (!match) return null;
    let time = Date.UTC(Number(match[1] || year), Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6]), Number((match[7] || '').padEnd(3,'0').slice(0,3)));
    if (!match[1] && previous !== null && previous - time > 180 * 86400000) {
      year++;
      time = Date.UTC(year, Number(match[2]) - 1, Number(match[3]), Number(match[4]), Number(match[5]), Number(match[6]), Number((match[7] || '').padEnd(3,'0').slice(0,3)));
    }
    previous = time;
    return time;
  });
}

function getOtaChartHistory(session, seriesId = '', logs = [], logIndex = 0) {
  const metadataType = session.metadata?.map(record => record.data?.metadata?.deviceType).find(value => value !== undefined && value !== null);
  const deviceType = metadataType !== undefined ? /^\d+$/.test(String(metadataType)) ?
    resolveOtaFirmwareType(metadataType)?.enumConst || String(metadataType) : String(metadataType) : session.target || '';
  return [
    ...(session.history || []).map(sample => ({
      ...sample,address:session.address,seriesId,deviceType,
      firmwareVersion:session.kind === 'sequence' ? '' : session.version,
      sequenceName:session.sequenceName,sequenceId:session.kind === 'sequence' ? session.sequenceId : undefined,
      serverId:session.serverId
    })),
    ...(session.sensors || []).flatMap((sensor,index) => (sensor.history || []).map(event => ({
      timestamp:event.timestamp,address:session.address,stage:'Device to Sensor',
      sensorAddress:sensor.address,sensorType:sensor.type,state:event.state,error:event.error,version:event.version,
      current:Number.isFinite(event.packet) && event.packet >= 0 ? event.packet : null,
      total:null,percent:null,seriesId:`${seriesId}:sensor:${index}`
    }))),
    ...getOtaSensorInfoChartHistory(session,logs,logIndex)
  ].map(sample => ({sample,time:otaChartTimes([{timestamp:session.startedAt},sample])[1]}))
    .sort((a,b) => a.time === null || b.time === null ? 0 : a.time - b.time)
    .map(({sample}) => sample);
}

function getOtaSensorInfoChartHistory(session, logs, logIndex) {
  if (!session.address || session.kind === 'sequence') return [];
  const targetType = resolveOtaFirmwareType(session.target);
  return (logs[logIndex]?.progress.sensorInfo || []).flatMap((sensor,sensorIndex) => {
    const type = resolveOtaFirmwareType(sensor.typeCode,'device');
    if (sensor.address !== session.address || (targetType?.isSensor && targetType.enumConst !== type?.enumConst)) return [];
    return (sensor.observations || []).map((record,index) => ({
      timestamp:record.firstSeen || record.lastSeen,address:session.address,stage:'Sensor Info',
      sensorAddress:sensor.sensorAddress,sensorType:type?.deviceName || sensor.typeCode,
      connection:record.connection,version:record.version,serial:record.serialNumber,
      lastSeen:record.lastSeen,reports:record.reports,current:null,percent:null,total:null,
      chartSampleId:`${logIndex}:info:${sensorIndex}:${index}`,seriesId:`${logIndex}:info:${sensorIndex}`
    }));
  });
}

function otaChartSampleDescription(sample) {
  if (sample.stage === 'Device packet requests') {
    return [
      `Requested firmware sequence: ${sample.current}`,
      sample.finalSequence !== undefined ? `Reported final sequence: ${sample.finalSequence}` : '',
      sample.lineNumber ? `Source line: ${sample.lineNumber}` : '',
      'A request does not confirm receipt or installation.'
    ].filter(Boolean).join('\n');
  }
  if (sample.stage === 'Sensor Info') {
    return [
      `${sample.address || 'Unknown node'} : Sensor Info (independent diagnostics)`,
      `Addr: ${formatSensorAddress(sample.sensorAddress,true) || 'Unknown address'}`,
      `Type: ${sample.sensorType || 'Not recorded'}`,
      `Connection: ${formatSensorConnection(sample.connection)}`,
      sample.version ? `Current Firmware: ${sample.version}` : '',
      sample.serial ? `Serial: ${sample.serial}` : '',
      sample.reports ? `Reports: ${sample.reports}` : '',
      sample.lastSeen ? `Last seen: ${sample.lastSeen}` : ''
    ].filter(Boolean).join('\n');
  }
  if (sample.stage === 'Device to Sensor') {
    return [
      `${sample.address || 'Unknown node'} : Device to Sensor : ${sample.current === null ? 'Packet not recorded' : `Packet ${sample.current}`} (total not recorded)`,
      `Addr: ${formatSensorAddress(sample.sensorAddress, true) || 'Unknown address'}`,
      `Type: ${sample.sensorType || 'Sensor'}`,
      sample.version ? `Current Firmware: ${sample.version}` : '',
      sample.state ? `Status: ${sample.state}` : '',
      sample.error ? `Error: ${sample.error}` : ''
    ].filter(Boolean).join('\n');
  }
  return [
    `${sample.address || 'Unknown node'} : ${sample.stage || 'Unclassified'} : ${Math.round(sample.percent * 100) / 100}% [Packet ${Number(sample.current)}/${Number(sample.total)}]`,
    sample.deviceType ? `Device Type: ${sample.deviceType}` : '',
    sample.firmwareVersion ? `OTA Firmware: ${sample.firmwareVersion}` : '',
    sample.sequenceName ? `Sequence: ${sample.sequenceName}` : '',
    sample.sequenceId !== undefined && sample.sequenceId !== null ? `Sequence ID: ${sample.sequenceId}` : '',
    sample.serverId !== undefined && sample.serverId !== null ? `Slave ID: ${sample.serverId}` : ''
  ].filter(Boolean).join('\n');
}

function buildOtaProgressChart(history, range = null, times = otaChartTimes(history), width = 1000) {
  const hasSensors = history.some(sample => sample.stage === 'Device to Sensor');
  const requestOnly = history.length > 0 && history.every(sample => sample.stage === 'Device packet requests');
  const hasInfo = history.some(sample => sample.stage === 'Sensor Info');
  const sensorMax = history.reduce((max,sample) => sample.stage === 'Device to Sensor' ? Math.max(max,sample.current || 0) : max,1);
  const requestMax = history.reduce((max,sample) => sample.stage === 'Device packet requests' ? Math.max(max,sample.current || 0,sample.finalSequence || 0) : max,1);
  const height = 360, left = 55, right = hasSensors ? 95 : 20, top = 28, bottom = 55;
  const plotWidth = width - left - right, plotHeight = height - top - bottom - (hasInfo ? 32 : 0);
  const timed = times.length > 0 && times.every(time => time !== null);
  const min = range?.[0] ?? (timed ? times.reduce((min,time) => Math.min(min,time),Infinity) : 0);
  const max = range?.[1] ?? (timed ? times.reduce((max,time) => Math.max(max,time),-Infinity) : Math.max(0,history.length - 1));
  let requestMin = 0, requestUpper = requestMax;
  const fullRange = !range || !timed || times.every(time => time >= min && time <= max);
  if (requestOnly && !fullRange) {
    const visible = history.reduce((bounds,sample,index) => {
      if (times[index] >= min && times[index] <= max && Number.isFinite(sample.current)) {
        bounds[0] = Math.min(bounds[0],sample.current);
        bounds[1] = Math.max(bounds[1],sample.current);
      }
      return bounds;
    },[Infinity,-Infinity]);
    if (Number.isFinite(visible[0])) {
      const padding = Math.max(2,Math.ceil((visible[1] - visible[0]) * 0.05));
      requestMin = Math.max(0,visible[0] - padding);
      requestUpper = visible[1] + padding;
    }
  }
  const points = history.map((sample, index) => ({
    time:timed ? times[index] : index, sample,
    x: left + (max === min ? 0.5 : ((timed ? times[index] : index) - min) / (max - min)) * plotWidth,
    y: sample.stage === 'Sensor Info' ? top + plotHeight + 20 :
      top + (1 - (sample.stage === 'Device to Sensor' ? (sample.current || 0) / sensorMax :
        sample.stage === 'Device packet requests' ? ((sample.current || 0) - requestMin) / (requestUpper - requestMin) : sample.percent / 100)) * plotHeight,
    label: `${sample.timestamp || `Sample ${index + 1}`} • ${otaChartSampleDescription(sample)}`,
    tooltip: otaChartSampleDescription(sample)
  })).filter(point => point.time >= min && point.time <= max).sort((a,b) => a.time - b.time);
  const colors = {'CCU to CM':'var(--accent-primary)', 'CM to Device':'var(--accent-teal)', 'Device to Sensor':'var(--accent-orange)', 'Device packet requests':'var(--accent-primary)', Unclassified:'var(--text-secondary)'};
  const groups = new Map();
  for (const point of points) {
    const key = `${point.sample.seriesId || ''}|${point.sample.stage || 'Unclassified'}`;
    if (!groups.has(key)) groups.set(key,[]);
    groups.get(key).push(point);
  }
  const series = [...groups.values()].map(samples => {
    const stage = samples[0].sample.stage || 'Unclassified';
    if (stage === 'Sensor Info') return samples.map(point => {
      const color = ['0','2'].includes(String(point.sample.connection)) ? 'var(--accent-orange)' :
        String(point.sample.connection) === '1' ? 'var(--accent-teal)' : 'var(--text-secondary)';
      return `<path class="sensor-info-chart-marker" d="M ${point.x} ${point.y - 5} l 5 5 l -5 5 l -5 -5 Z" fill="${color}"/><line x1="${point.x}" x2="${point.x}" y1="${top}" y2="${point.y - 5}" stroke="${color}" stroke-dasharray="3 5" opacity="0.35"/>`;
    }).join('');
    const packets = stage === 'Device to Sensor' ? samples.filter(point => point.sample.current !== null) : samples;
    return `<polyline points="${packets.map(point => `${point.x},${point.y}`).join(' ')}" fill="none" stroke="${colors[stage]}" stroke-width="2.5" vector-effect="non-scaling-stroke"/>` +
      (stage === 'Device to Sensor' ? samples.map(point => `<circle cx="${point.x}" cy="${point.y}" r="3" fill="${colors[stage]}"/>`).join('') : '') +
      (samples.length === 1 ? `<circle cx="${samples[0].x}" cy="${samples[0].y}" r="4" fill="${colors[stage]}"/>` : '');
  }).join('');
  const yLabels = [0,25,50,75,100].map(value => {
    const y = top + (1 - value / 100) * plotHeight;
    return `<line x1="${left}" y1="${y}" x2="${width - right}" y2="${y}" stroke="var(--border-color)"/><text x="${left - 8}" y="${y + 4}" fill="var(--text-secondary)" font-size="12" text-anchor="end">${requestOnly ? Math.round(requestMin + (requestUpper - requestMin) * value / 100) : `${value}%`}</text>`;
  }).join('');
  const buildHits = (lanePoints, hitTop, hitHeight, lane) => {
    const timeGroups = new Map();
    for (const point of lanePoints) {
      if (!timeGroups.has(point.time)) timeGroups.set(point.time,[]);
      timeGroups.get(point.time).push(point);
    }
    const columns = [...timeGroups.values()];
    return columns.map((column,index) => {
      const from = index ? (columns[index - 1][0].x + column[0].x) / 2 : left;
      const to = index + 1 < columns.length ? (column[0].x + columns[index + 1][0].x) / 2 : width - right;
      return column.sort((a,b) => a.y - b.y).map((point,row) => {
        const label = escapeHtml(point.label);
        return `<rect class="chart-hit-target" data-chart-lane="${lane}" x="${from}" y="${hitTop + row * hitHeight / column.length}" width="${Math.max(0,to - from)}" height="${hitHeight / column.length}" fill="transparent" tabindex="0" role="img" aria-label="${label}" data-tooltip="${escapeHtml(point.tooltip)}" data-chart-x="${point.x}" data-chart-y="${point.y}" data-chart-time="${escapeHtml(point.sample.timestamp || `Sample ${index + 1}`)}"></rect>`;
      }).join('');
    }).join('');
  };
  const hits = buildHits(points.filter(point => point.sample.stage !== 'Sensor Info'),top,plotHeight,'ota') +
    buildHits(points.filter(point => point.sample.stage === 'Sensor Info'),top + plotHeight + 4,28,'sensor-info');
  const first = escapeHtml(points[0]?.sample.timestamp || 'First sample');
  const last = escapeHtml(points.at(-1)?.sample.timestamp || 'Last sample');
  const sensorAxis = hasSensors ? [...new Set([0,0.25,0.5,0.75,1].map(fraction => Math.round(sensorMax * fraction)))].map(value => `<text x="${width - right + 8}" y="${top + (1 - value / sensorMax) * plotHeight + 4}" fill="var(--accent-orange)" font-size="12">${value}</text>`).join('') +
    `<text x="${width - right}" y="15" fill="var(--accent-orange)" font-size="11" text-anchor="end">Sensor packet count</text>` : '';
  return `<div class="chart-container" style="height:362px; width:100%; padding:0;"><svg class="chart-svg" style="width:100%; height:100%; touch-action:none; user-select:none;" preserveAspectRatio="xMidYMid meet" viewBox="0 0 ${width} ${height}" role="img" aria-label="${requestOnly ? 'Requested firmware sequence by recorded sample' : 'OTA packet progress by recorded sample'}">
    ${yLabels}${sensorAxis}${series}${hasInfo ? `<text x="${left}" y="${top + plotHeight + 12}" fill="var(--text-secondary)" font-size="10">Sensor Info</text>` : ''}${points.length ? '' : '<text x="500" y="160" fill="var(--text-secondary)" text-anchor="middle">No samples in this time range</text>'}
    <text x="${left}" y="${height - 15}" fill="var(--text-secondary)" font-size="12">${first}</text><text x="${width - right}" y="${height - 15}" fill="var(--text-secondary)" font-size="12" text-anchor="end">${last}</text>${hits}
    <g class="ota-chart-hover" style="display: none; pointer-events: none;"><line y1="${top}" y2="${top + plotHeight}" stroke="var(--accent-primary)" stroke-width="1.5" stroke-dasharray="4 3"/><circle r="4" fill="var(--accent-primary)"/><rect y="0" height="20" rx="4" fill="var(--accent-primary)"/><text y="14" fill="#fff" text-anchor="middle" font-size="12"></text></g>
    <rect class="ota-chart-selection" y="${top}" height="${plotHeight}" fill="var(--accent-primary)" opacity="0.2" style="display:none; pointer-events:none;"/></svg><div class="reboot-chart-tooltip ota-chart-tooltip" role="tooltip" hidden></div></div>
    <p style="color: var(--text-muted);">${points.length} / ${history.length} samples &bull; ${timed ? 'Elapsed log time' : 'Timestamps missing: log-order axis, time zoom unavailable'}${requestOnly ? ' &bull; Requested firmware sequence (not confirmed delivery or installation)' : ` &bull; <span style="color:var(--accent-primary)">CCU to CM</span> &bull; <span style="color:var(--accent-teal)">CM to Device</span>${hasSensors ? ' &bull; <span style="color:var(--accent-orange)">Device to Sensor (right axis: packets; no percentage inferred; status-only markers on baseline)</span>' : ''}${hasInfo ? ' &bull; Sensor Info diamonds (independent, source-wide): teal = connected; orange = disconnected / disconnect hold; gray = unknown. Marker lane is not packet progress.' : ''} &bull; Unclassified`}</p>`;
}

function setupOtaChartHover(svg) {
  const marker = svg.querySelector('.ota-chart-hover');
  if (!marker) return;
  const line = marker.querySelector('line');
  const circle = marker.querySelector('circle');
  const background = marker.querySelector('rect');
  const label = marker.querySelector('text');
  const hide = () => { marker.style.display = 'none'; };
  const show = target => {
    if (!target?.classList.contains('chart-hit-target')) { hide(); return; }
    const x = Number(target.dataset.chartX);
    const y = Number(target.dataset.chartY);
    const timestamp = target.dataset.chartTime;
    if (!Number.isFinite(x) || !Number.isFinite(y)) { hide(); return; }
    marker.style.display = '';
    line.setAttribute('x1', x);
    line.setAttribute('x2', x);
    circle.setAttribute('cx', x);
    circle.setAttribute('cy', y);
    label.textContent = timestamp;
    const svgWidth = svg.viewBox?.baseVal.width || 1000;
    const width = Math.min(svgWidth - 40, label.getComputedTextLength() + 16);
    const center = Math.max(width / 2 + 5, Math.min(svgWidth - 5 - width / 2, x));
    background.setAttribute('x', center - width / 2);
    background.setAttribute('width', width);
    label.setAttribute('x', center);
  };
  svg.addEventListener('pointermove', event => show(event.target));
  svg.addEventListener('pointerleave', hide);
  svg.addEventListener('focusin', event => show(event.target));
  svg.addEventListener('focusout', hide);
}

function getOtaWorkspaceLogs() { return root.OtaWorkspaceLogs || []; }

function openOtaProgressChart(index, sessionIndex = 0, kind = 'firmware') {
  const logs = getOtaWorkspaceLogs();
  const log = logs[index];
  const result = log?.progress?.sessions?.length ? log.progress.sessions[sessionIndex] : log?.progress;
  const seenInfo = new Set();
  const history = (index === -1 ? logs.flatMap((source,logIndex) => (source.progress.sessions?.length ? source.progress.sessions : [source.progress]).flatMap((session,attempt) =>
    (session.kind || 'firmware') === kind ? getOtaChartHistory(session,`${logIndex}:${attempt}`,logs,logIndex) : [])) :
    (result ? getOtaChartHistory(result,`${index}:${sessionIndex}`,logs,index) : [])).filter(sample => {
      if (!sample.chartSampleId) return true;
      if (seenInfo.has(sample.chartSampleId)) return false;
      seenInfo.add(sample.chartSampleId);
      return true;
    });
  if (!history.length) {
    showToast('No OTA packet history available.', 'warning');
    return;
  }
  openModal(index === -1 ? 'All OTA progress' : `OTA progress: ${escapeHtml(log.name)} &mdash; attempt ${sessionIndex + 1}${result.address ? `, node ${escapeHtml(result.address)}` : ''}`,
    `<div id="otaChartControls"></div><div id="otaChartPlot"></div>`,
    history.map(sample => {
      const description = otaChartSampleDescription(sample);
      if (sample.stage === 'Device to Sensor' || sample.stage === 'Sensor Info') return `${sample.timestamp}\t${description}`;
      const details = description.split('\n').slice(1);
      return `${sample.timestamp}\t${sample.address || 'Unknown node'}\t${sample.stage || 'Unclassified'}\t${Number(sample.current)} / ${Number(sample.total)}\t${Math.round(sample.percent * 100) / 100}%${details.length ? '\n' + details.join('\n') : ''}`;
    }).join('\n'));
  setupOtaChartZoom(history);
}

function setupOtaTimeBrush(container, times, bounds, range, onChange, onReset) {
  const span = bounds[1] - bounds[0];
  const disabled = !Number.isFinite(span) || span <= 0 || times.some(time => time === null);
  const buckets = Array(100).fill(0);
  if (!disabled) for (const time of times) buckets[Math.min(99,Math.floor((time - bounds[0]) / span * 100))]++;
  const max = Math.max(1,...buckets);
  container.innerHTML = `<svg viewBox="0 0 1000 54" preserveAspectRatio="none" style="display:block; width:100%; height:54px; touch-action:none; user-select:none; border:1px solid var(--border-color); border-radius:6px;" aria-label="OTA time window brush">
    ${buckets.map((count,index) => `<rect x="${10 + index * 9.8}" y="${50 - count / max * 34}" width="8.5" height="${count / max * 34}" fill="var(--accent-primary)" opacity="0.25"/>`).join('')}
    <rect data-brush="leftShade" y="0" height="54" fill="var(--text-secondary)" opacity="0.15"/>
    <rect data-brush="rightShade" y="0" height="54" fill="var(--text-secondary)" opacity="0.15"/>
    <rect data-brush="window" y="1" height="52" fill="var(--accent-primary)" fill-opacity="0.08" stroke="var(--accent-primary)" stroke-width="2" style="cursor:grab;"/>
    ${['start','end'].map(edge => `<rect data-brush="${edge}" y="16" width="8" height="22" rx="4" fill="var(--bg-card)" stroke="var(--accent-primary)" stroke-width="2" role="slider" tabindex="${disabled ? -1 : 0}" aria-label="${edge === 'start' ? 'Start' : 'End'} of OTA time window" aria-disabled="${disabled}" style="cursor:ew-resize;"/>`).join('')}</svg>
    <div data-brush-readout style="display:flex; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-top:8px; font-size:12px;"></div>`;
  const svg = container.querySelector('svg');
  const part = name => svg.querySelector(`[data-brush="${name}"]`);
  const xOf = time => disabled ? 10 : 10 + (time - bounds[0]) / span * 980;
  const draw = selected => {
    const start = xOf(selected[0]), end = disabled ? 990 : xOf(selected[1]);
    part('leftShade').setAttribute('width',start);
    part('rightShade').setAttribute('x',end);
    part('rightShade').setAttribute('width',1000 - end);
    part('window').setAttribute('x',start);
    part('window').setAttribute('width',Math.max(0,end - start));
    for (const [edge,index] of [['start',0],['end',1]]) {
      const handle = part(edge);
      handle.setAttribute('x',xOf(selected[index]) - 4);
      handle.setAttribute('aria-valuemin',bounds[0]);
      handle.setAttribute('aria-valuemax',bounds[1]);
      handle.setAttribute('aria-valuenow',selected[index]);
      handle.setAttribute('aria-valuetext',disabled ? 'Time unavailable' : new Date(selected[index]).toISOString().slice(5,23).replace('T',' '));
    }
    container.querySelector('[data-brush-readout]').textContent = disabled ? 'Time brush unavailable: missing timestamps or a single recorded time.' :
      `Showing: ${new Date(selected[0]).toISOString().slice(5,23).replace('T',' ')} → ${new Date(selected[1]).toISOString().slice(5,23).replace('T',' ')} • Drag handles to slice log time; drag the selected window to move it; double-click to reset`;
  };
  draw(range);
  if (disabled) return;
  const minimum = Math.min(span,Math.max(1000,span * 0.001));
  const timeOf = event => {
    const box = svg.getBoundingClientRect();
    const x = Math.max(10,Math.min(990,(event.clientX - box.left) / box.width * 1000));
    return bounds[0] + (x - 10) / 980 * span;
  };
  let drag = null;
  svg.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    const time = timeOf(event);
    const box = svg.getBoundingClientRect();
    const tolerance = 10 / box.width * span;
    const mode = Math.abs(time - range[0]) <= tolerance ? 'start' : Math.abs(time - range[1]) <= tolerance ? 'end' :
      time > range[0] && time < range[1] && range[1] - range[0] < span ? 'pan' : 'new';
    drag = {mode,origin:time,initial:[...range],next:[...range]};
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  svg.addEventListener('pointermove', event => {
    if (!drag) return;
    const time = timeOf(event), [start,end] = drag.initial;
    if (drag.mode === 'start') drag.next = [Math.min(end - minimum,time),end];
    else if (drag.mode === 'end') drag.next = [start,Math.max(start + minimum,time)];
    else if (drag.mode === 'pan') {
      const next = Math.max(bounds[0],Math.min(bounds[1] - (end - start),start + time - drag.origin));
      drag.next = [next,next + end - start];
    } else drag.next = [Math.min(drag.origin,time),Math.max(drag.origin,time)];
    draw(drag.next);
  });
  svg.addEventListener('pointerup', event => {
    if (!drag) return;
    const next = drag.next;
    drag = null;
    if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
    if (next[1] - next[0] >= minimum) onChange(...next);
    else draw(range);
  });
  svg.addEventListener('pointercancel', () => { drag = null; draw(range); });
  svg.addEventListener('dblclick',onReset);
  for (const [edge,index] of [['start',0],['end',1]]) part(edge).addEventListener('keydown',event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    const next = [...range];
    const value = event.key === 'Home' ? bounds[0] : event.key === 'End' ? bounds[1] : range[index] + (event.key === 'ArrowLeft' ? -1 : 1) * span / 100;
    next[index] = index === 0 ? Math.max(bounds[0],Math.min(range[1] - minimum,value)) : Math.min(bounds[1],Math.max(range[0] + minimum,value));
    onChange(...next);
    document.querySelector(`#otaTimeBrush [data-brush="${edge}"]`)?.focus({preventScroll:true});
  });
}

function setupOtaChartZoom(history) {
  const chartRight = history.some(sample => sample.stage === 'Device to Sensor') ? 95 : 20;
  const times = otaChartTimes(history);
  const timed = times.every(time => time !== null);
  const bounds = timed ? times.reduce((bounds,time) => [Math.min(bounds[0],time),Math.max(bounds[1],time)],[Infinity,-Infinity]) : [0,0];
  let range = [...bounds];
  const controls = document.getElementById('otaChartControls');
  const plot = document.getElementById('otaChartPlot');
  const days = timed ? [...new Set(times.map(time => new Date(time).toISOString().slice(0,10)))].sort() : [];
  const dayOptions = time => days.map(day => `<option value="${day}" ${day === new Date(time).toISOString().slice(0,10) ? 'selected' : ''}>${day.slice(5)}</option>`).join('');
  const applyRange = (start, end) => {
    const from = Math.max(bounds[0],start), to = Math.min(bounds[1],end);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) {
      showToast('Select a valid time range within the recorded log dates.', 'warning');
      return;
    }
    range = [from,to]; render();
  };
  const render = () => {
    const disabled = !timed || bounds[0] === bounds[1];
    controls.innerHTML = `<div style="background:var(--bg-secondary); padding:12px; border:1px solid var(--border-color); border-radius:8px; margin-bottom:12px;">
      <div style="display:flex; gap:8px; flex-wrap:wrap; align-items:center; margin-bottom:12px;"><strong>Time Window</strong>
      <button type="button" class="btn ${range[0] === bounds[0] && range[1] === bounds[1] ? 'btn-primary' : 'btn-outline'} btn-sm" id="otaChartAll">All Data</button>
      ${[5,15,30,60,180,360,720,1440].map(minutes => `<button class="btn btn-outline btn-sm" data-ota-duration="${minutes * 60000}" ${disabled ? 'disabled' : ''}>${minutes < 60 ? `${minutes}m` : `${minutes / 60}h`}</button>`).join('')}
      ${days.map(day => `<button class="btn btn-outline btn-sm" data-ota-day="${day}">${day.slice(5)}</button>`).join('')}
      <button class="btn btn-outline btn-sm" id="otaChartPrev" ${disabled ? 'disabled' : ''}>Prev</button>
      <button class="btn btn-outline btn-sm" id="otaChartNext" ${disabled ? 'disabled' : ''}>Next</button>
      <details><summary class="btn btn-outline btn-sm">Set Exact Time</summary><div style="display:flex; flex-wrap:wrap; gap:8px; padding:8px;">
      <label>From <select id="otaChartFromDay" ${disabled ? 'disabled' : ''}>${timed ? dayOptions(range[0]) : ''}</select> <input type="time" id="otaChartFrom" step="0.001" value="${timed ? new Date(range[0]).toISOString().slice(11,23) : ''}" ${disabled ? 'disabled' : ''}/></label>
      <label>To <select id="otaChartToDay" ${disabled ? 'disabled' : ''}>${timed ? dayOptions(range[1]) : ''}</select> <input type="time" id="otaChartTo" step="0.001" value="${timed ? new Date(range[1]).toISOString().slice(11,23) : ''}" ${disabled ? 'disabled' : ''}/></label>
      <button class="btn btn-primary btn-sm" id="otaChartApply" ${disabled ? 'disabled' : ''}>Apply Range</button></div></details>
      <button type="button" class="btn btn-outline btn-sm" id="otaChartReset">Reset Zoom</button></div><div id="otaTimeBrush"></div></div>`;
    let chartWidth = Math.max(600,plot.clientWidth || 1000);
    plot.innerHTML = buildOtaProgressChart(history, timed ? range : null, times, chartWidth);
    chartWidth = Math.max(600,plot.querySelector('.chart-svg').clientWidth || chartWidth);
    plot.innerHTML = buildOtaProgressChart(history, timed ? range : null, times, chartWidth);
    const svg = plot.querySelector('.chart-svg');
    setupRebootChartTooltip(svg);
    setupOtaChartHover(svg);
    const reset = () => { range = [...bounds]; render(); };
    document.getElementById('otaChartReset').onclick = reset;
    document.getElementById('otaChartAll').onclick = reset;
    setupOtaTimeBrush(document.getElementById('otaTimeBrush'),times,bounds,range,applyRange,reset);
    controls.querySelectorAll('[data-ota-duration]').forEach(button => {
      button.onclick = () => applyRange(range[0],range[0] + Number(button.dataset.otaDuration));
    });
    controls.querySelectorAll('[data-ota-day]').forEach(button => {
      button.onclick = () => { const start = Date.parse(`${button.dataset.otaDay}T00:00:00Z`); applyRange(start,start + 86400000 - 1); };
    });
    for (const [id,direction] of [['otaChartPrev',-1],['otaChartNext',1]]) {
      document.getElementById(id).onclick = () => {
        const span = range[1] - range[0];
        const start = Math.max(bounds[0],Math.min(bounds[1] - span,range[0] + direction * span));
        applyRange(start,start + span);
      };
    }
    document.getElementById('otaChartApply').onclick = () => {
      const from = document.getElementById('otaChartFrom').value;
      const to = document.getElementById('otaChartTo').value;
      applyRange(Date.parse(`${document.getElementById('otaChartFromDay').value}T${from}Z`),Date.parse(`${document.getElementById('otaChartToDay').value}T${to}Z`));
    };
    svg.addEventListener('dblclick', reset);
    let start = null;
    const xOf = event => {
      const point = svg.createSVGPoint();
      point.x = event.clientX; point.y = event.clientY;
      return Math.max(55, Math.min(chartWidth - chartRight, point.matrixTransform(svg.getScreenCTM().inverse()).x));
    };
    const selection = svg.querySelector('.ota-chart-selection');
    svg.addEventListener('pointerdown', event => {
      if (disabled || event.button !== 0) return;
      start = xOf(event);
      svg.setPointerCapture(event.pointerId);
      event.preventDefault();
    });
    svg.addEventListener('pointermove', event => {
      if (start === null) return;
      const end = xOf(event);
      selection.style.display = '';
      selection.setAttribute('x', Math.min(start,end));
      selection.setAttribute('width', Math.abs(end - start));
      svg.querySelector('.ota-chart-hover').style.display = 'none';
      plot.querySelector('.reboot-chart-tooltip').hidden = true;
    });
    svg.addEventListener('pointerup', event => {
      if (start === null) return;
      const end = xOf(event), from = start;
      start = null;
      selection.style.display = 'none';
      if (svg.hasPointerCapture(event.pointerId)) svg.releasePointerCapture(event.pointerId);
      if (Math.abs(end - from) < 12) return;
      const span = range[1] - range[0];
      range = [range[0] + (Math.min(from,end) - 55) / (chartWidth - 55 - chartRight) * span, range[0] + (Math.max(from,end) - 55) / (chartWidth - 55 - chartRight) * span];
      render();
    });
    svg.addEventListener('pointercancel', () => { start = null; selection.style.display = 'none'; });
  };
  render();
}


root.OtaAndroidParser = {scanOtaLogStream, parseOtaLogProgress, createOtaLogParser, otaStreamIsEvidence, otaChartTimes, renderOtaLogProgress, renderSensorInfo, renderResetEvents, setupOtaChartZoom, buildOtaProgressChart, getOtaDeviceInfo, deviceTypes:OTA_DEVICE_TYPE_DEFINITIONS};
Object.assign(root, {openOtaAlertRaw, setOtaRawWrap, openOtaProgressChart, setOtaDataExpanded, setOtaAttemptExpanded, navigateOtaData});
if (typeof module !== 'undefined') module.exports = root.OtaAndroidParser;
})(typeof globalThis !== 'undefined' ? globalThis : this);
