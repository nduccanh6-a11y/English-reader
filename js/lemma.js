// Nhận ra từ gốc: went → go, running → run, children → child, better → good...

// Động từ bất quy tắc: "gốc|quá khứ|quá khứ phân từ" (nhiều dạng ngăn bởi /)
const IRREGULAR_VERBS = `arise|arose|arisen,awake|awoke|awoken,be|was/were|been,bear|bore|borne/born,beat|beat|beaten,
become|became|become,begin|began|begun,bend|bent|bent,bet|bet|bet,bid|bid|bid,bind|bound|bound,bite|bit|bitten,
bleed|bled|bled,blow|blew|blown,break|broke|broken,breed|bred|bred,bring|brought|brought,build|built|built,
burn|burnt|burnt,burst|burst|burst,buy|bought|bought,cast|cast|cast,catch|caught|caught,choose|chose|chosen,
cling|clung|clung,come|came|come,cost|cost|cost,creep|crept|crept,cut|cut|cut,deal|dealt|dealt,dig|dug|dug,
do|did|done,draw|drew|drawn,dream|dreamt|dreamt,drink|drank|drunk,drive|drove|driven,dwell|dwelt|dwelt,
eat|ate|eaten,fall|fell|fallen,feed|fed|fed,feel|felt|felt,fight|fought|fought,find|found|found,flee|fled|fled,
fling|flung|flung,fly|flew|flown,forbid|forbade|forbidden,forget|forgot|forgotten,forgive|forgave|forgiven,
freeze|froze|frozen,get|got|got/gotten,give|gave|given,go|went|gone,grind|ground|ground,grow|grew|grown,
hang|hung|hung,have|had|had,hear|heard|heard,hide|hid|hidden,hit|hit|hit,hold|held|held,hurt|hurt|hurt,
keep|kept|kept,kneel|knelt|knelt,know|knew|known,lay|laid|laid,lead|led|led,lean|leant|leant,leap|leapt|leapt,
learn|learnt|learnt,leave|left|left,lend|lent|lent,let|let|let,lie|lay|lain,light|lit|lit,lose|lost|lost,
make|made|made,mean|meant|meant,meet|met|met,mistake|mistook|mistaken,overcome|overcame|overcome,
pay|paid|paid,put|put|put,quit|quit|quit,read|read|read,ride|rode|ridden,ring|rang|rung,rise|rose|risen,
run|ran|run,say|said|said,see|saw|seen,seek|sought|sought,sell|sold|sold,send|sent|sent,set|set|set,
sew|sewed|sewn,shake|shook|shaken,shed|shed|shed,shine|shone|shone,shoot|shot|shot,show|showed|shown,
shrink|shrank|shrunk,shut|shut|shut,sing|sang|sung,sink|sank|sunk,sit|sat|sat,slay|slew|slain,sleep|slept|slept,
slide|slid|slid,sling|slung|slung,slit|slit|slit,smell|smelt|smelt,speak|spoke|spoken,speed|sped|sped,
spell|spelt|spelt,spend|spent|spent,spill|spilt|spilt,spin|spun|spun,spit|spat|spat,split|split|split,
spoil|spoilt|spoilt,spread|spread|spread,spring|sprang|sprung,stand|stood|stood,steal|stole|stolen,
stick|stuck|stuck,sting|stung|stung,stink|stank|stunk,stride|strode|stridden,strike|struck|struck,
string|strung|strung,strive|strove|striven,swear|swore|sworn,sweep|swept|swept,swell|swelled|swollen,
swim|swam|swum,swing|swung|swung,take|took|taken,teach|taught|taught,tear|tore|torn,tell|told|told,
think|thought|thought,throw|threw|thrown,thrust|thrust|thrust,tread|trod|trodden,understand|understood|understood,
undertake|undertook|undertaken,upset|upset|upset,wake|woke|woken,wear|wore|worn,weave|wove|woven,
weep|wept|wept,win|won|won,wind|wound|wound,withdraw|withdrew|withdrawn,wring|wrung|wrung,write|wrote|written,
can|could|could,will|would|would,shall|should|should,may|might|might,beget|begot|begotten,behold|beheld|beheld,
forsee|foresaw|foreseen,foretell|foretold|foretold,mislead|misled|misled,outdo|outdid|outdone,
overtake|overtook|overtaken,oversee|oversaw|overseen,overthrow|overthrew|overthrown,partake|partook|partaken,
rebuild|rebuilt|rebuilt,redo|redid|redone,repay|repaid|repaid,rethink|rethought|rethought,retell|retold|retold,
uphold|upheld|upheld,withhold|withheld|withheld,withstand|withstood|withstood,undo|undid|undone,
underwent|underwent|undergone,undergo|underwent|undergone,forego|forewent|foregone,saw|sawed|sawn,
hew|hewed|hewn,mow|mowed|mown,sow|sowed|sown,strew|strewed|strewn,smite|smote|smitten,stave|stove|stove,
cleave|clove|cloven,thrive|throve|thriven,dive|dove|dived,shear|shore|shorn,weave|wove|woven`;

const IRREGULAR_OTHER = {
  // danh từ số nhiều bất quy tắc
  children: 'child', men: 'man', women: 'woman', feet: 'foot', teeth: 'tooth', geese: 'goose',
  mice: 'mouse', lice: 'louse', oxen: 'ox', people: 'person', dice: 'die', criteria: 'criterion',
  phenomena: 'phenomenon', data: 'datum', analyses: 'analysis', crises: 'crisis', theses: 'thesis',
  knives: 'knife', wives: 'wife', lives: 'life', wolves: 'wolf', leaves: 'leaf', halves: 'half',
  selves: 'self', shelves: 'shelf', thieves: 'thief', loaves: 'loaf', calves: 'calf',
  // so sánh bất quy tắc
  better: 'good', best: 'good', worse: 'bad', worst: 'bad', more: 'much', most: 'much',
  less: 'little', least: 'little', further: 'far', furthest: 'far', farther: 'far', farthest: 'far',
  elder: 'old', eldest: 'old',
  // đại từ/động từ đặc biệt
  is: 'be', am: 'be', are: 'be', was: 'be', were: 'be', been: 'be', being: 'be',
  has: 'have', having: 'have', does: 'do', doing: 'do', went: 'go', goes: 'go',
  him: 'he', her: 'she', them: 'they', us: 'we', me: 'i',
};

const CONTRACTIONS = { "won't": 'will', "can't": 'can', "shan't": 'shall', "ain't": 'be', "i'm": 'i' };

const irregular = new Map();
for (const item of IRREGULAR_VERBS.split(',')) {
  const [base, past, pp] = item.trim().split('|');
  if (!base) continue;
  for (const f of [...past.split('/'), ...pp.split('/')]) {
    if (f !== base && !irregular.has(f)) irregular.set(f, base);
  }
}
for (const [k, v] of Object.entries(IRREGULAR_OTHER)) irregular.set(k, v);

const CVC = /(^|[^aeiou])[aeiou][^aeiouwxy]$/;

// Sinh các dạng gốc có thể có (chưa kiểm tra từ điển), theo thứ tự ưu tiên.
// derived = true: xét cả -er/-est/-ly/-ness (chỉ dùng khi bản thân từ không có trong từ điển).
function baseForms(w, derived) {
  const out = [];
  const add = (x) => { if (x && x.length > 1 && x !== w) out.push(x); };
  const ends = (s) => w.endsWith(s) && w.length > s.length + 1;
  const stem = (s) => w.slice(0, w.length - s.length);

  if (irregular.has(w)) add(irregular.get(w));

  // -ed / -ing / -er / -est
  for (const suf of derived ? ['ing', 'ed', 'er', 'est'] : ['ing', 'ed']) {
    if (!ends(suf)) continue;
    const s = stem(suf);
    if (suf === 'ing' && w.endsWith('ying')) add(s.slice(0, -1) + 'ie'); // lying → lie
    if (suf !== 'ing' && s.endsWith('i')) add(s.slice(0, -1) + 'y'); // tried, happier → try, happy
    if (CVC.test(s)) { add(s + 'e'); add(s); } else { add(s); add(s + 'e'); } // hoped → hope, wanted → want
    if (/([bdgmnprtl])\1$/.test(s)) add(s.slice(0, -1)); // stopped → stop
    if (suf === 'ed' || suf === 'er') add(w.slice(0, -1)); // used → use, larger → large
  }
  // -s / -es / -ies
  if (ends('ies')) add(stem('ies') + 'y');
  if (ends('ves')) { add(stem('ves') + 'f'); add(stem('ves') + 'fe'); }
  if (ends('es') && /(s|x|z|ch|sh|o)$/.test(stem('es'))) add(stem('es'));
  if (ends('s') && !w.endsWith('ss')) add(stem('s'));
  if (ends('es')) add(stem('es'));
  if (derived) {
    // -ly / -ily / -ness
    if (ends('ily')) add(stem('ily') + 'y');
    if (ends('ly')) { add(stem('ly')); add(stem('ly') + 'le'); add(stem('ly') + 'e'); }
    if (ends('iness')) add(stem('iness') + 'y');
    if (ends('ness')) add(stem('ness'));
  }
  return out;
}

// Chuẩn hoá từ: chữ thường, dấu nháy cong → thẳng.
export function normalize(word) {
  return word.toLowerCase().replace(/[’‘`]/g, "'");
}

/**
 * Trả về danh sách từ có trong từ điển liên quan tới `word`, ưu tiên chính nó rồi tới dạng gốc.
 * @param {string} word
 * @param {(w:string)=>boolean} has  hàm kiểm tra từ có trong từ điển
 */
export function candidates(word, has) {
  let w = normalize(word);
  const result = [];
  const push = (x) => { if (x && has(x) && !result.includes(x)) result.push(x); };

  push(w);
  // Rút gọn: don't → do, John's → John, I'll → I
  if (w.includes("'")) {
    if (CONTRACTIONS[w]) push(CONTRACTIONS[w]);
    let core = w;
    if (w.endsWith("n't")) core = w.slice(0, -3);
    else core = w.replace(/'(s|ll|re|ve|d|m)$/, '').replace(/'$/, '');
    if (core !== w) {
      push(core);
      if (!has(core)) for (const b of baseForms(core, true)) push(b);
      else for (const b of baseForms(core, false)) { push(b); break; }
      return result.slice(0, 3);
    }
  }
  const exists = result.length > 0;
  const limit = exists ? 2 : 2;
  for (const b of baseForms(w, !exists)) {
    push(b);
    if (result.length >= limit) break;
  }
  return result;
}
