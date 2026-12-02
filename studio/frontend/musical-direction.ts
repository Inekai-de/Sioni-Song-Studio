import type * as ReactAPI from "react";

// The same style tags go into the native song, templates and short tests. Old songs need no migration.
const voices = { auto: "", male: "male lead vocal", female: "female lead vocal" } as const;
const harmonies = {
  auto: "",
  flowing: "smooth voice leading with shared chord tones and a returning melodic motif",
  tension: "a recurring motif with harmonic tension that resolves at phrase endings",
} as const;

const labels: Record<string, string[]> = {
  de: ["Gesangsstimme","Automatisch","Mann","Frau","Harmonie","Wie beschrieben","Ruhig und fließend","Spannung und Auflösung","Deine eigene Stimme ist ausgewählt."],
  en: ["Lead voice","Automatic","Male","Female","Harmony","Follow description","Smooth and flowing","Tension and release","Your own voice is selected."],
  fr: ["Voix principale","Automatique","Homme","Femme","Harmonie","Selon la description","Douce et fluide","Tension et résolution","Ta propre voix est sélectionnée."],
  es: ["Voz principal","Automática","Hombre","Mujer","Armonía","Según la descripción","Suave y fluida","Tensión y resolución","Tu propia voz está seleccionada."],
  it: ["Voce principale","Automatica","Uomo","Donna","Armonia","Come descritta","Dolce e fluida","Tensione e risoluzione","È selezionata la tua voce."],
  pl: ["Głos prowadzący","Automatycznie","Męski","Żeński","Harmonia","Według opisu","Łagodna i płynna","Napięcie i rozwiązanie","Wybrano własny głos."],
  tr: ["Ana vokal","Otomatik","Erkek","Kadın","Armoni","Açıklamaya göre","Yumuşak ve akıcı","Gerilim ve çözülme","Kendi sesiniz seçili."],
  ru: ["Ведущий вокал","Автоматически","Мужской","Женский","Гармония","По описанию","Мягкая и плавная","Напряжение и разрешение","Выбран ваш голос."],
  uk: ["Провідний вокал","Автоматично","Чоловічий","Жіночий","Гармонія","За описом","М’яка й плавна","Напруження і розв’язання","Обрано ваш голос."],
  ja: ["主旋律の歌声","自動","男性","女性","和声","説明に従う","滑らかな進行","緊張と解決","登録した声を使用します。"],
  zh: ["主唱","自动","男声","女声","和声","按描述","平稳流畅","紧张与解决","已选用自己的声音。"],
  pt: ["Voz principal","Automática","Homem","Mulher","Harmonia","Segundo a descrição","Suave e fluida","Tensão e resolução","A tua própria voz está selecionada."],
};
function selected<T extends string>(style: string, options: Record<T,string>): T {
  const tags = style.toLowerCase().split(",").map(tag => tag.trim());
  return (Object.keys(options) as T[]).find(key => options[key] && tags.includes(options[key])) ?? "auto" as T;
}
function replaceTag(style: string, options: Record<string,string>, choice: string) {
  const keep = style.split(",").map(tag => tag.trim()).filter(tag => tag && !Object.values(options).includes(tag.toLowerCase()));
  return [options[choice], ...keep].filter(Boolean).join(", ");
}
export function harmonyStyle(style = "") { return harmonies[selected(style, harmonies)]; }
export function withoutHarmony(style: string) {
  return harmonyStyle(style) ? replaceTag(style, harmonies, "auto") : style;
}
export function withoutLeadVoice(style: string) {
  return selected(style, voices) === "auto" ? style : replaceTag(style, voices, "auto");
}
type SongDirection = {prompt?: string; style?: string; instrumental?: boolean; voice_profile_id?: string | null};
export function applyLeadVoice<T extends SongDirection>(request: T): T {
  const style = request.style ?? "";
  const voice = selected(style, voices);
  if (voice === "auto") return request;
  if (request.instrumental || request.voice_profile_id) return {...request, style: withoutLeadVoice(style)};
  // Only steer descriptions of a lead. Keep backing vocals, duet parts, quotes in lyrics and the editable draft.
  const opposite = voice === "male" ? "female" : "male";
  const lead = /\b(?:(backing|background|supporting|harmony|choral)\s+)?(male|female)(\s+(?:lead\s+(?:vocals?|singer|voice)|vocals?\b|vocalist\b|singer\b))(?!\s+(?:harmony|harmonies|backing|duet))/gi;
  const german = /\b(männlich|weiblich)(e[nmrs]?)?(\s+(?:Leadstimme|Hauptstimme|Leadgesang|Gesangsstimme))\b/gi;
  function steer(text:string) {
    return text.replace(lead,(match,backing,gender,suffix,offset,input)=>
      !backing && gender.toLowerCase()===opposite && !/\b(?:no|without|and|und)\s+$/i.test(input.slice(0,offset)) ? voice+suffix : match)
      .replace(german,(match,_gender,ending,suffix,offset,input)=>/\b(?:ohne|keine[nmr]?)\s+$/i.test(input.slice(0,offset))
        ? match : (voice==="male"?"männlich":"weiblich")+(ending||"")+suffix);
  }
  return {...request,prompt:request.prompt===undefined ? undefined : steer(request.prompt),style:replaceTag(steer(style),voices,voice)};
}
export type DirectionFieldsProps = {
  locale: string; style?: string; onChange: (style:string)=>void;
  vocal?: boolean; ownVoice?: boolean; music?: boolean;
};
export function directionFields(React: typeof ReactAPI) {
  return function DirectionFields({locale,style="",onChange,vocal=false,ownVoice=false,music=true}:DirectionFieldsProps) {
    const t = labels[locale.split("-")[0]] || labels.en;
    function field(name:string, title:string, options:Record<string,string>, names:string[], disabled=false) {
      return React.createElement("label",{className:"field",key:name},React.createElement("span",{className:"lbl"},title),
        React.createElement("select",{name,"aria-label":title,value:disabled?"auto":selected(style,options),disabled,
          onChange:(event:ReactAPI.ChangeEvent<HTMLSelectElement>)=>onChange(replaceTag(style,options,event.target.value))},
          Object.keys(options).map((value,index)=>React.createElement("option",{value,key:value},names[index]))),
        disabled && React.createElement("span",{className:"small"},t[8]));
    }
    return React.createElement(React.Fragment,null,
      vocal && field("lead_voice",t[0],voices,t.slice(1,4),ownVoice),
      music && field("harmony",t[4],harmonies,t.slice(5,8)));
  };
}
