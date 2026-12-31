export function sessionDurationMinutes(startTime, endTime) {
  if (!startTime || !endTime) return 0;
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  if ([startHour, startMinute, endHour, endMinute].some(Number.isNaN)) return 0;
  const start = startHour * 60 + startMinute;
  const end = endHour * 60 + endMinute;
  return Math.max(0, end - start);
}

export function billingUnits(minutes) {
  if (!minutes) return 0;
  return Math.max(1, Math.round(minutes / 15));
}


export const authorizationCodes = ['97153','97155','97156','97151'];
const round = value => Math.round(value*100)/100;
const dateOnly = value => String(value || '').slice(0,10);
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === value;
const validTime = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value || '');

function allowanceNumber(value, multiplier) {
  if (value == null || String(value).trim() === "") return null;
  if (!["string","number"].includes(typeof value)) return null;
  if (typeof value === "string" && !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(value.trim())) return null;
  const number = Number(value);
  return number >= 0 && Number.isSafeInteger(number * multiplier) ? number : null;
}

// Keep payer entries separate from all display conversions.
export function authorizationAllowance(service = {}) {
  const enteredHours = allowanceNumber(service.hours, 4);
  const enteredUnits = allowanceNumber(service.units, 1);
  const invalid = (enteredHours === null && Boolean(String(service.hours ?? "").trim()))
    || (enteredUnits === null && Boolean(String(service.units ?? "").trim()));
  const verified = service.unitsVerified === true && enteredUnits !== null;
  const mismatch = enteredHours !== null && enteredUnits !== null && enteredHours * 4 !== enteredUnits;
  const equivalentHours = enteredUnits === null ? null : enteredUnits / 4;
  const approvedHours = verified ? equivalentHours : enteredHours;
  const approvedUnits = enteredUnits ?? (enteredHours === null || invalid ? null : enteredHours * 4);
  let basis = null;
  if (verified && enteredUnits > 0) basis = "units";
  else if (!invalid && !mismatch && enteredHours > 0) basis = enteredUnits === null ? "hours" : "matched";
  return { enteredHours, enteredUnits, approvedHours, approvedUnits, equivalentHours, verified, invalid, mismatch, basis };
}

// Consume existing encounter records only. No ledger, cached usage, or writes.
export function authorizationUtilization(client, sessions = [], period = client.profile?.authorization || {}) {
  const encounters = new Map();
  const representations = [
    ...sessions.filter(record=>record.clientId===client.id && !record.clinicalDataOnly).map(record=>({record,history:false})),
    ...['97151','97155'].flatMap(code=>(client[`note${code}History`] || [])
      .filter(record=>!record.clientId || record.clientId===client.id).map(record=>({record,history:true})))
  ];
  for (const source of representations) {
    const record=source.record;
    // serviceType is the persisted code for direct/parent sessions. No note-text inference.
    const code=String(record.serviceCode || (record.serviceType==='parent-training' ? '97156' : record.serviceType || (source.history ? '' : '97153')));
    if (!authorizationCodes.includes(code)) continue;
    const date=dateOnly(record.date);
    const id=record.sessionId || record.id;
    const identity=id ? `${code}:id:${id}` : `${code}:time:${date}:${record.startTime}:${record.endTime}:${record.therapist || record.providerSignature || ''}:${record.setting || ''}`;
    const previous=encounters.get(identity);
    const revision=String(record.updatedAt || record.lastSavedAt || record.createdAt || '');
    if (!previous || revision>previous.revision || (revision===previous.revision && source.history)) {
      encounters.set(identity,{...source,code,date,revision});
    }
  }
  const rows=[];
  for (const {record,history,code,date} of encounters.values()) {
    const status=String(record.noteStatus || record.status || '').trim().toLowerCase();
    if (record.deleted || record.deletedAt || record.discarded || record.discardedAt
      || ['deleted','discarded','abandoned','cancelled','canceled','invalid'].includes(status)
      || ['deleted','discarded','abandoned','cancelled','canceled','invalid'].includes(String(record.status || '').toLowerCase())) continue;
    // Same finalized/amended rule as SOAP history; legacy notes are explicitly
    // recognized by the existing legacy ID convention. Drafts are not usage.
    const complete=status==='amended' || status==='finalized' || record.finalized
      || (history && String(record.id || '').startsWith('legacy-'));
    if (!complete || !String(history ? record.note || '' : record.soapNote || '').trim()) continue;
    if (!validDate(date) || !validDate(period.startDate) || !validDate(period.endDate)
      || date<period.startDate || date>period.endDate) continue;
    if (!validTime(record.startTime) || !validTime(record.endTime)) continue;
    const minutes=sessionDurationMinutes(record.startTime,record.endTime);
    if (!Number.isFinite(minutes) || minutes<=0) continue;
    rows.push({code,minutes,units:billingUnits(minutes)});
  }
  const periodValid = validDate(period.startDate) && validDate(period.endDate) && period.startDate <= period.endDate;
  return authorizationCodes.map(code=>{
    const allowance = authorizationAllowance(period.services?.[code] || {});
    const usedMinutes=rows.filter(row=>row.code===code).reduce((sum,row)=>sum+row.minutes,0);
    const usedUnits=rows.filter(row=>row.code===code).reduce((sum,row)=>sum+row.units,0);
    const usedHours=round(usedMinutes/60);
    const { basis, approvedUnits, approvedHours } = allowance;
    const available = periodValid && basis !== null;
    const hoursOnly = basis === "hours";
    const remainingUnits = !available ? null : hoursOnly
      ? round((approvedHours * 60 - usedMinutes) / 15) : approvedUnits - usedUnits;
    const remainingHours = !available ? null : hoursOnly
      ? round((approvedHours * 60 - usedMinutes) / 60) : remainingUnits / 4;
    const percentUsed = !available ? null : round(100 * (hoursOnly
      ? usedMinutes / (approvedHours * 60) : usedUnits / approvedUnits));
    return {code,usedMinutes,usedHours,usedUnits,...allowance,periodValid,remainingHours,remainingUnits,percentUsed};
  });
}
