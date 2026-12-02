/** ACE-Step stores the numerator alone for its four supported meters. */
export function meterText(value: unknown): string {
  const raw=String(value ?? "").trim();
  if (/^[1-9]\d?\s*\/\s*(?:2|4|8|16)$/.test(raw)) return raw.replace(/\s/g,"");
  if (raw==="6") return "6/8";
  return ["2","3","4"].includes(raw) ? raw+"/4" : "";
}
export function aceMeter(value: unknown): string {
  const meter=meterText(value);
  return ["2/4","3/4","4/4","6/8"].includes(meter) ? meter.split("/")[0] : "";
}
