import { readFileSync, writeFileSync } from "node:fs";

const path = process.env.REPO_ROOT
  ? `${process.env.REPO_ROOT}/apps/desktop/src/i18n/messages/gu.ts`
  : "apps/desktop/src/i18n/messages/gu.ts";
const text = readFileSync(path, "utf8");
const lines = text.split("\n");

const start = lines.findIndex((l) => l.includes('"scenario.kicker"'));
const end = lines.findIndex((l, i) => i > start && l.trim() === "" && !l.includes("scenario"));

const block = [
  "  \"scenario.kicker\": \"દृश્ય સંદર્ભ પરિદृશ્ય (માત્ર ચિત્રાત્મક)\",",
  "  \"scenario.title\": \"દृश્ય સંદર્ભ પરિદृશ્ય\",",
  "  \"scenario.description\": \"એક ચિત્રાત્મક હવામાન કે હવામાન-પેટર્ણ પરિદृશ્ય પસંદ કરો જે એક એક્સ્પો મુલાકાતીને એવી બાહ્ય સંદર્ભ સમજવામાં મદદ કરે છે જે માછલી-ખેતર ઓપરેટર ધ્યાનમાં લેતો હોઈ શકે છે. આ ફક્ત દৃশ્ય-સંદર્ભ દৃশ્ય છે. તે માપેલ તળાવ વાંચન, અનુમાન, ચેતવણી કે જૈવિક ગણતરી બદલતું નથી\",",
  "  \"scenario.noSelection.title\": \"કોઈ પરિદࣾય પસંદ કર્યું નથી\",",
  "  \"scenario.noSelection.body\": \"કોઈ પરિદࣾય પસંદ કર્યું નથી. આ એક તટસ્થ ડિફોલ્ટ દৃশ્ય છે. તે સામાન્ય તળાવ સ્થિતિ ચકાસે નહીં\",",
  "  \"scenario.selectorLabel\": \"દৃশ્ય સંદર્ભ પરિদ৤ય પસંદકર્તા\",",
  "  \"scenario.clearLabel\": \"પરિਦࣾય સાફ કરો / સામાન્ય દৃশ્ય પર પરત\",",
  "  \"scenario.clearHint\": \"પરિਦࣾય સાફ કરવાથી તટસ્થ કોઈ-પસંદ-નથી દৃশ્ય પર પરત આવો. પસંદગી ફક્ત સ્થાનિક પ્રસ્તુતિ છે અને સંગ્રહિત થતી નથી\",",
  "  \"scenario.banner\": \"સિમ્યુલેટેડ પરિਦࣾય — ફક્ત દৃশ્ય સંદર્ભ\",",
  "  \"scenario.notLiveNote\": \"આ પસંద કરેલ પરિਦࣾય ફક્ત દৃশ્ય-સંદર્ભ ચિત્રાત્મક છે. તે માપેલ તળાવ વાંચન, અનુમાન, ચેતવણી કે જૈવિક ગણતરી બદલતું નથી\",",
  "  \"scenario.notImplicationNote\": \"આ દৃশ્ય એ બતાવતું નથી કે બધા છ પરિਦࣾયો હવે થઈ રહ્યા છે\",",
  "  \"scenario.noWeatherCall\": \"આ પરિਦࣾય પસંଦକର୍ତ୍ତા લାઇવ હવામાન પૂર્વકર્તાને કોલ કરતું નથી અને પરિਦ࣪ય સંદર્ભને વર્તમાન કે અનુમાન હવામાન સાથે મિશ્રિત કરતું નથી\",",
  "  \"scenario.replaySeparate\": \"પરિਦ࣪ય સંદર્ભ ઈતિહાસિક રીપ્લેથી અલગ રાખવામાં આવ્યો છે. જો રીપ્લે સક્રિય હોય, તો પરિਦ࣪ય પસંଦକର୍ତ୍ତા છુપાવવામાં આવે છે, જેથી રીપ્લે એવી પરિਦ࣪ય સાથે દਰ୍ଶାବାତું નથી જે ઈત\",",
  "  \"scenario.heavyRain.label\": \"ભારે વરસાદ / વરસાદની ઘટના\",",
  "  \"scenario.heavyRain.cue\": \"ચિત્રાત્મક વરસાદ-સંદર્ભ દৃশ્ય\",",
  "  \"scenario.heavyRain.explanation\": \"ચિત્રાત્મક વરસાદ-સંદર્ભ દৃশ્ય. વરસાદ પ્રવાહ અને તળાવ-સ્તર સંચાલન માટે સંબંધિત હોઈ શકે છે, પરંતુ આ દৃশ્ય વરસાદનું માપ નથી અને માપેલ તળાવ પ્રતિક્રિયા બતાવતું નથી\",",
  "  \"scenario.extremeHeat.label\": \"ચરમ ગરમી / લૂણા\",",
  "  \"scenario.extremeHeat.cue\": \"ચિત્રાત્મક ગરમી-સંદર્ભ દৃশ્ય\",",
  "  \"scenario.extremeHeat.explanation\": \"ચિત્રાત્મક ગરમી-સંદર્ભ દৃশ્ય. તે તળાવ-તાપમાન વાંચન કે ઓઝન સંખ્યાની અનુમાન નથી\",",
  "  \"scenario.cloudy.label\": \"વાદળી / ઓછી-સૂર્યપ્રકાશ સમયગાળો\",",
  "  \"scenario.cloudy.cue\": \"ચિત્રાત્મક ઓછી-સૂર્યપ્રકાશ દৃশ્ય\",",
  "  \"scenario.cloudy.explanation\": \"ચિત્રાત્મક ઓછી-સૂર્યપ્રકાશ દৃশ્ય. તે માપેલ વાદળી અવલોકન કે ફોટોસિન્થેસિસ, ઓઝન કે તળાવ રસાયણશાસ્ત્રનું અનુમાન નથી\",",
  "  \"scenario.elNino.label\": \"એલ નિન્યો\",",
  "  \"scenario.elNino.cue\": \"હવામાન-પેટર્ણ સંદર્ભ દৃশ્ય\",",
  "  \"scenario.elNino.explanation\": \"હવામાન-પેટર્ણ સંદર્ભ દৃশ્ય. એલ નિન્યો એ મોટો હવામાન પેટર્ણ છે. અસરો પ્રદેશ અને ઋતુ દ્વારા બદલાય છે; તે સ્થાનિક હવામાન અવલોકન કે સ્થાનિક અનુમાન નથી\",",
  "  \"scenario.laNina.label\": \"લા નીના\",",
  "  \"scenario.laNina.cue\": \"હવામાન-પેટર્ણ સંદર્ભ દৃশ્ય\",",
  "  \"scenario.laNina.explanation\": \"હવામાન-પેટર્ણ સંદર્ભ દৃश્ય. લા નીના એ મોટો હવામાન પેટર્ણ છે. અસરો પ્રદેશ અને ઋતુ દ્વારા બદલાય છે; તે સ્થાનિક હવામાન અવલોકન કે સ્થાનિક અનુમાન નથી\",",
  "  \"scenario.cyclone.label\": \"ચક્રવાત / તીવ્ર તાવ\",",
  "  \"scenario.cyclone.cue\": \"ચિત્રાત્મક તીવ્ર તાવ સંદર્ભ દৃশ્ય માત્ર\",",
  "  \"scenario.cyclone.explanation\": \"ચિત્રાત્મક તીવ્ર તાવ સંદર્ભ દৃश્ય માત્ર. તે સક્રિય ચક્રવાત ચેતવણી, સ્થાન-ચોક્કસ ચેતવણી કે અનુમાન નથી. કોઈ સક્રિય-ઘટના સ્થિતિ દર્શાવવામાં આવે નથી\",",
].join("\n");

const out = [...lines.slice(0, start), block, "", ...lines.slice(end)].join("\n");
writeFileSync(path, out, "utf8");
console.log("rewrote gu.ts scenario block with clean single-closed values, no duplicated draft tail");
