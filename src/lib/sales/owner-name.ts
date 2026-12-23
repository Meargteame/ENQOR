/**
 * Finds the owner's name in a company's own words, by fixed rules. Calling someone by the wrong name
 * is worse than "Hi there", so every rule here needs the name and the role in one statement, and any
 * doubt (a review, staff, a past owner, an old founder, a different business) means no name.
 */
import type { SitePage } from "./website";

export type Owner = { name: string; quote: string; url: string };
type Hit = { name: string; quote: string; raw?: string };

/** Inside a sentence a name must start with a common US first name: that's what tells "owned by Blake Harmon" from "owned by Blue Harbor Partners". */
const FIRST = new Set((
  "aaron abby abe abel abigail abraham adam adrian adriana agnes al alan albert alberto alejandro alex alexander alexandra alexis alfred alfredo alice alicia allan allen allison alvin alyssa amanda amber amy ana andre andrea andres andrew andy angel angela angelo angie anita ann anna anne annette annie anthony antonio april arlene armando arnold arthur arturo ashley audrey austin " +
  "barb barbara barry becky ben benjamin benny bernard bernie bert beth betty beverly bill billie billy blaine blake bob bobbie bobby bonnie brad bradley brady brandi brandon brandy brenda brendan brent brett brian brianna bridget britt brittany brock bruce bryan bryant bryce bud buddy byron " +
  "caleb calvin cameron candace carl carla carlos carmen carol carole caroline carolyn carrie casey catherine cathy cecil cesar chad charlene charles charlie charlotte chase chelsea cheryl chester chet chris christian christie christina christine christopher christy chuck cindy claire clara clarence claude clay clayton cliff clifford clifton clint clinton clyde cody cole colin colleen connie connor cory corey courtney craig cristina crystal curt curtis cynthia " +
  "daisy dale dallas dalton damian damon dan dana daniel daniela danielle danny darin darla darlene darrell darren darryl daryl dave david dawn dean deanna debbie deborah debra dee denise dennis denny derek derrick desiree devin devon diana diane dianne dick diego dillon dirk dolores dominic don donald donna donnie donny dora doreen doris dorothy doug douglas drew duane dustin dusty dwayne dwight dylan " +
  "earl ed eddie edgar edith eduardo edward edwin eileen elaine eleanor elena eli elias elijah elizabeth ellen elmer emily emma enrique eric erica erick erik erika erin ernest ernesto ernie ethan eugene eva evan evelyn " +
  "felipe felix fernando florence floyd fran frances francis francisco frank franklin fred freddie frederick gabriel gabriela gail garrett garry gary gavin gene george gerald gerard gerardo gerry gilbert gina ginger glen glenn gloria gordon greg gregg gregory gretchen guadalupe guillermo gus guy gwen " +
  "hank hannah harold harry harvey hayden hazel heath heather hector heidi helen henry herb herbert herman hugh hugo ian ira irene irma isaac isabel ismael israel ivan jack jackie jacob jacqueline jaime jake james jamie jan jane janet janice jared jasmine jason javier jay jean jeanette jeanne jeff jeffery jeffrey jen jenna jennifer jenny jeremiah jeremy jerome jerry jesse jessica jessie jesus jill jim jimmie jimmy jo joan joann joanna joanne jodi jody joe joel joey johanna john johnathan johnnie johnny jon jonathan jordan jorge jose joseph josh joshua joy joyce juan juanita judith judy julia julian julie julio june justin " +
  "kaitlyn karen kari karl karla kate katelyn katherine kathleen kathryn kathy katie katrina kay kayla keith kelley kelli kellie kelly kelsey ken kendra kenneth kenny kent kerry kevin kim kimberly kirk kris krista kristen kristi kristin kristina kristine kristy kurt kyle " +
  "lance larry laura lauren laurie lawrence leah lee leland lena leo leon leonard leroy les leslie lester levi lillian linda lindsay lindsey lisa lloyd logan lois lonnie lonny loren lorenzo loretta lori lorraine lou louis louise lucas lucy luis luke lydia lyle lynn lynne " +
  "mack mandy manny manuel marc marcia marco marcos marcus margaret maria marian marianne marie marilyn mario marion marisol marjorie mark marla marlene marsha marshall martha martin marty marvin mary mason mathew matt matthew maureen maurice max megan melanie melinda melissa melvin meredith michael michele michelle miguel mike mildred milton mindy misty mitch mitchell molly monica monique morris moses myron " +
  "nancy naomi natalie natasha nate nathan nathaniel neal neil nelson nicholas nichole nick nicolas nicole nina noah noel nora norm norma norman oliver olivia omar orlando oscar otis owen pablo paige pam pamela pat patricia patrick patsy patti patty paul paula pauline pedro peggy penny perry pete peter phil philip phillip phyllis preston " +
  "rachel rafael ralph ramiro ramon randal randall randy raul ray raymond rebecca regina reggie reginald rene renee rex rhonda ricardo rich richard rick rickey ricky rita rob robbie robert roberta roberto robin rocky rod roderick rodney rodolfo roger roland ron ronald ronda ronnie rory rosa rose rosemary ross roy ruben ruby rudy russ russell rusty ruth ryan " +
  "sabrina sal sally salvador sam samantha samuel sandra sandy santiago sara sarah saul scott scotty sean seth shane shannon sharon shaun shawn sheila shelby sheldon shelley shelly sheri sherri sherry shirley sid sidney silvia skip sonia sonya spencer stacey staci stacy stan stanley stephanie stephen steve steven stewart stuart sue summer susan suzanne sylvia " +
  "tamara tami tammy tanner tanya tara taylor ted teresa terrance terrence terri terry thelma theodore theresa tim timothy tina toby todd tom tommy toni tony tonya tori tracey traci tracie tracy travis trent trevor trey tricia trisha tristan troy ty tyler tyrone valerie vanessa vern vernon veronica vic vicki vickie vicky victor victoria vince vincent virgil virginia vivian " +
  "wade wallace wally walt walter wanda ward warren wayne wendell wendy wes wesley whitney will willard william willie wilma winston wyatt xavier yolanda yvette yvonne zach zachary zack"
).split(" "));

/** Words that make a capitalised pair a company, a place or a heading instead of a person. */
const NOT_A_NAME = /\b(heating|cooling|air|hvac|heat|plumbing|electric|mechanical|services?|company|inc|llc|corp|group|partners|holdings|capital|brands?|brothers|sons?|associates|international|national|county|city|our|team|meet|the|about|contact|home|homes|comfort|customer|office|general|vice|sales|project|family|free|new|call|request|owned|locally|experts?|systems?|controls|industries|president|owner|founder|foundation|university|college|read|more|learn|view|book|schedule|get|click|menu|careers?|financing|reviews?|gallery|blog|privacy|follow|find|see|why|best|quality|areas?|maintenance|repairs?|installation|options|offers|specials)\b/i;
const WORD = "[A-Z][a-z]+(?:['’-][A-Z]?[a-z]{2,}|[A-Z][a-z]+){0,3}";
/** Never half of a longer name: "Dan Hale's father" and "Dan Hale Plumbing" are not Dan Hale. */
const TAIL = "(?:,? (?:Jr|Sr|II|III)\\b\\.?)?(?!['’\\w])(?! (?!Owner|President|Founder)[A-Z][a-z])";
/** "Dan Hale", "Dan J. Hale, Jr.", "Dan and Sue Hale", "Dan Hale and Bob Lee" (reads the first). */
const PERSON = `(${WORD}(?: [A-Z]\\.)?(?: (?:and|&) ${WORD}(?: [A-Z]\\.)?)? (?:(?:[A-Z]\\.|${WORD}) )?(?:O['’])?${WORD}${TAIL})`;
const LINE_NAME = /^[A-Z][a-z'’.-]+(?: [A-Z][a-z'’.-]+)?(?: (?:and|&) [A-Z][a-z'’.-]+)?(?: [A-Z][A-Za-z'’.-]*){1,2}(?:,? (?:Jr|Sr|II|III)\.?)?$/;

const tidy = (s: string) => s.replace(/\s+/g, " ").replace(/ & /g, " and ").trim();
/** "DAN HALE" on a team card is "Dan Hale". */
const uncap = (s: string) => (/^[A-Z][A-Z .'’&,-]{4,40}$/.test(s) ? s.replace(/\bAND\b/g, "and").replace(/[A-Z]{2,}/g, (w) => w[0] + w.slice(1).toLowerCase()) : s);
const known = (s: string) => { const [a, b] = s.split(/ (?:and|&) /); return FIRST.has(a.split(" ")[0].toLowerCase()) && (!b || FIRST.has(b.split(" ")[0].toLowerCase())); };
const person = (s: string) => (!NOT_A_NAME.test(s) && known(s) ? tidy(s) : null);
/** On a line of its own beside a title, an uncommon first name is fine: the title says it's a person. */
const lineName = (s: string) => { const t = uncap(s.trim()); return LINE_NAME.test(t) && !NOT_A_NAME.test(t) && !TITLE_LINE.test(t) ? tidy(t) : null; };

// Titles. "Owner Operated" and "Vice President" are not titles of an owner; "Founder" alone may be long gone.
const TITLE_WORDS = "(?:[\\s,/&|+-]|and|co|sole|proud|current|owners?|operators?|founders?|president|ceo|sales|manager|general|master|licensed|lead|service|plumber|electrician|hvac|technician|tech|installer|estimator|estimates|contractor|comfort|advisor|consultant)*";
const OWNER_TITLE = new RegExp(`^(?=.*\\b(?:owners?|president|ceo)\\b)(?!.*\\bvice\\b)${TITLE_WORDS}$`, "i");
const FOUNDER_TITLE = /^(?:co-?)?founders?$/i;
const TITLE_LINE = /\b(?:manager|technician|installer|dispatcher|coordinator|director|supervisor|assistant|representative|apprentice|president|owner|advisor|accountant|foreman)\b/i;
const PAST = /\b(?:former|formerly|past|previous|previously|original|originally|once|late|retired|retiring|then|first|prior|ex)[\s-]+(?:[a-z]+[\s-]+){0,2}$/i;
const RELATIVE = /\b(?:father|dad|grandfather|grandpa|grandparents?|parents?|mother|mom|uncle|in-law|great-)/i;

// Customers talk about owners too, and some of them own other businesses.
const REVIEW_HEAD = /\b(?:reviews?|testimonials?|(?:customers?|clients?|people|neighbors) (?:are )?(?:say|saying|think|love)|happy customers)\b/i;
const OWN_HEAD = /^(?:about\b|our (?:story|history|team|owners?|company)|meet\b|who we are|contact|history|the .{0,30}\bstory$)/i;
const CUSTOMER = /\b(?:recommend|thank(?:s| you)|came (?:out|to|by)|showed up|(?:called|contacted|hired|chose) us|needed an?|great (?:job|work|service|experience|company)|excellent|fantastic|awesome|(?:my|our) (?:house|unit|furnace|a\/?c|ac unit|system|heater|air conditioner|basement|boiler)|i (?:called|had|was|would|highly|have used|can't)|we (?:called|had them|were so|used)|\d(?:\.\d)? stars?|five stars?)\b/i;

// Signs that whoever started the company may not run it today.
const HANDED_ON = /\b(?:second|third|fourth|fifth|2nd|3rd|4th|5th)[\s-]+generation|\bgenerations\b|\b(?:took|taken|taking|takes) over\b|\bpassed (?:away|on|down|the)\b|\bin (?:loving )?memory\b|\blegacy\b|\bretire(?:d|ment)\b(?! (?:military|veterans?|police|law|fire|service))|\bnew (?:owners?|ownership|management)\b|\b(?:sold|bought|purchased|acquired) (?:out|by|(?:the |this |our )?(?:company|business|firm))\b|\bhis (?:sons?|daughter|grandson)\b|\b(?:my|his|her|their|our) (?:father|dad|grandfather)\b|\bat the helm\b|\bnow (?:owned|led|run|operated|managed)\b|\bmerged\b/i;
const SOLD_ON = /\bhis (?:sons?|daughter|grandson)\b|\b(?:took|taken) over\b|\bpassed away\b|\bretired\b|\bnow (?:owned|led|run|operated|managed)\b/i;
const OUR_LETTER = /\b(?:our (?:company|customers|family|team|business|mission|clients|promise|goal)|we (?:look forward|promise|treat|believe|strive|want|are committed)|serving you)\b/i;
const RECENT = 30;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const GENERIC = /^(?:heating|cooling|air|conditioning|hvac|plumbing|and|the|inc|llc|co|company|services?|mechanical|comfort|heat|electric|refrigeration|sons?|of|a|ac)$/i;
/** The words that mean this company and no other: its own name, "the company", "our business". */
function companyWords(name: string): string {
  const words = name.split(/[^A-Za-z0-9'’]+/).filter(Boolean);
  const own = words.map((w) => w.replace(/['’]s?$/, "")).filter((w) => w.length > 2 && !GENERIC.test(w)).map((w) => `${esc(w)}(?:['’]?s)?`);
  const start = words.length > 1 ? [words.slice(0, 2).map(esc).join("\\W+")] : [];
  return `(?:${[...own, ...start, "(?:the|this|our|his|her|their|your) (?:own )?(?:[a-z-]+ ){0,3}(?:company|business|shop|firm)", "(?:a|an) (?:small |family |local |heating |cooling |hvac |plumbing |and |& )+(?:company|business|shop)"].join("|")})`;
}

const sentences = (line: string) => line.split(/(?<!\b(?:[A-Z]|Jr|Sr|Mr|Mrs|Ms|Dr|St|Inc|Co|Corp|No))[.!?]["”]?\s+(?=["“A-Z])/);
const years = (s: string) => (s.match(/\b(?:19[3-9]|20[0-4])\d\b/g) ?? []).map(Number);
const ENDED = /\buntil\b|\bfrom (?:19|20)\d\d (?:to|-|–)/i;

function readPage(text: string, company: string) {
  const owners: Hit[] = [], buyers: Hit[] = [], founders: Hit[] = [], ours: string[] = [];
  const US = companyWords(company);
  const lines = text.split("\n").map((l) => l.trim());
  const cut = (s: string, at = 0) => { const from = s.length > 200 && at > 90 ? s.indexOf(" ", at - 90) + 1 : 0; return s.slice(from).replace(/\s+/g, " ").trim().slice(0, 200); };

  // One statement each. The name is always group 1.
  const OWNED_BY = new RegExp(`\\b[Oo]wned(?:(?:,| and| &)+ (?:independently )?(?:operated|managed|run)){0,2} by (?:[a-z-]+,? ){0,5}(?:Mr\\. |Mrs\\. )?${PERSON}`, "g");
  const OWNER_THEN_NAME = new RegExp(`(?:^|\\b(?:[Tt]he|[Oo]ur|[Cc]ompany|[Cc]urrent|[Aa]nd|[Ww]ith|[Mm]eet|[Ff]ounder|[Pp]resident|${US}(?:['’]s?)?) )(?:[Cc]o-)?(?:[Oo]wners?|OWNERS?)(?:(?:[ /-]| and | & )(?:[Oo]perators?|[Ff]ounders?|[Pp]resident))?(?:,| is| are|:)? ${PERSON}(?!,? of (?!${US}))`, "g");
  const NAME_THEN_OWNER = new RegExp(`${PERSON}(?:,| is| are| –| -|, who is)? (?:(?:the|our|your|a|and|proud|current|sole|founders?|operators?|CEO|[Pp]resident|Founders?|Operators?|Co-Founder)[ ,/&]+)*(?:[Cc]o-)?(?:[Oo]wners?|[Pp]resident)\\b(?!['’]s| [A-Z])( of [^.;,]{2,60})?`, "g");
  const NAME_OWNS = new RegExp(`${PERSON} (?:currently |now |still )?(?:owns?|own and operate|owns and operates|runs?) ${US}`, "g");
  const ASIDE = "(?:(?: and (?:his|her) (?:[a-z-]+,? )?[a-z-]+(?:,? [A-Z][a-z]+)?)?,? |, [^.;]{3,80}, )(?:first |originally |proudly |officially )?";
  const BOUGHT = new RegExp(`${PERSON}${ASIDE}(?:purchased|bought|acquired|took over|became (?:the )?owners? of) (?:[a-z]+ )?${US}`, "g");
  const STARTED = new RegExp(`${PERSON}${ASIDE}(?:founded|started|established|opened|launched|created|formed|began) (?:[a-z]+ )?${US}`, "g");
  const STARTED_BY = new RegExp(`(?:^|\\b(?:[Ww]e|[Ii]t|${US})\\b[^.;]{0,60}?(?: was| were|,)? (?:first |originally |proudly )?)(?:[Ff]ounded|[Ss]tarted|[Ee]stablished|[Oo]pened|[Ll]aunched|[Cc]reated|[Ff]ormed)(?: back)?(?: (?:in|on)(?: [A-Za-z]+)?(?: \\d{1,2},?)?(?: of)? (?:19|20)\\d\\d)? by (?:[a-z-]+,? ){0,6}(?:Mr\\. |Mrs\\. )?${PERSON}`, "g");
  /** A first name alone is enough only in the company's own voice: "our owner, Dan" or "I'm Dan, the owner". */
  const OUR_OWNER = new RegExp(`\\b[Oo]ur owner(?:,| is)? (${WORD})${TAIL}`, "g");
  const I_AM_OWNER = new RegExp(`\\b(?:I am|I['’]m|[Mm]y name is) (${WORD})(?:,| and (?:I am|I['’]m))? the (?:proud )?owner\\b(?! of (?!${US}))`, "g");
  const FOUNDER_OF_US = new RegExp(`${PERSON}(?:,| is| are) (?:the |our |a )?(?:[Cc]o-)?[Ff]ounders? (?:of|at) ${US}`, "g");
  const STARTING_OWN = new RegExp(`\\b(?:[Ss]tarting|[Oo]pening|[Ff]ounding|[Ll]aunching) (?:his|her|their) own (?:[a-z]+ )?(?:company|business|shop),? ${PERSON}`, "g");
  const MY_NAME = new RegExp(`\\b(?:I am|I['’]m|[Mm]y name is|[Mm]y name['’]s) ${PERSON}`, "g");

  const US_ANY = new RegExp(US);
  const I_OWN = new RegExp(`\\bI (?:[a-z]+ )?(?:own|founded|started|opened)\\b.*${US}|\\bowner of ${US}`);

  /** "Broad Oil, owned by Pat Lee" and "(owned by Pat Lee)" are about somebody else's company. */
  const othersCompany = (before: string) => {
    const b = before.replace(/(?:\b(?:family|locally|veteran|wom[ae]n|proudly|independently|privately|still|now)[\s-]*(?:and |& )?)+$/i, "");
    const named = b.match(/(?:(?:[A-Z][\w'’.]*|&|and),? )+$/)?.[0];
    return /\(\s*$/.test(b) || (!!named && !US_ANY.test(named));
  };

  let reviews = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i], next = lines[i + 1] ?? "", after = lines[i + 2] ?? "";
    if (line.length < 60) {
      if (OWN_HEAD.test(line)) reviews = false;
      // "Reviews" in a menu is followed by more menu; the real section is followed by someone's words.
      else if (REVIEW_HEAD.test(line) && lines.slice(i + 1, i + 5).some((l) => l.length > 60)) reviews = true;
    }
    // Someone's praise, then "Jane Roe, Owner": that's a customer with a business of their own.
    if (reviews || /^["“]/.test(lines[i - 1] ?? "") || CUSTOMER.test(lines[i - 1] ?? "") && line.length < 60) continue;

    // A name beside a title, on its own line
    const name = lineName(line);
    if (name && next.length < 60 && OWNER_TITLE.test(next)) { owners.push({ name, quote: cut(`${line}, ${next}`) }); continue; }
    if (name && FOUNDER_TITLE.test(next)) { founders.push({ name, quote: cut(`${line}, ${next}`) }); continue; }
    if (/^(?:(?:our|the|meet (?:the|our)|company) )?owners?\s*:?$/i.test(line) && !lineName(lines[i - 1] ?? "") && lineName(next) && !TITLE_LINE.test(after)) { owners.push({ name: lineName(next)!, quote: cut(`${line}, ${next}`) }); continue; }
    const split = line.length < 90 ? line.match(/^(.+?)\s*(?:[,|:]|\s[–—-])\s*(.+)$/) : null;
    if (split) {
      const [, a, b] = split;
      if (OWNER_TITLE.test(b) && lineName(a)) { owners.push({ name: lineName(a)!, quote: cut(line) }); continue; }
      if (OWNER_TITLE.test(a) && lineName(b)) { owners.push({ name: lineName(b)!, quote: cut(line) }); continue; }
      if ((FOUNDER_TITLE.test(b) && lineName(a)) || (FOUNDER_TITLE.test(a) && lineName(b))) { founders.push({ name: (FOUNDER_TITLE.test(b) ? lineName(a) : lineName(b))!, quote: cut(line) }); continue; }
    }
    // A letter from the company, unless the line under the name says they hold another job
    if (OUR_LETTER.test(lines.slice(Math.max(0, i - 12), i).join(" ")) && /^(?:sincerely|warm(?:est)? regards|best regards|kind regards|regards|respectfully)(?: yours)?\s*,?$/i.test(line) && lineName(next) && (!TITLE_LINE.test(after) || OWNER_TITLE.test(after))) { owners.push({ name: lineName(next)!, quote: cut(`${line} ${next}`) }); continue; }

    // Inside a sentence
    if (line.length < 15) continue;
    for (const s of sentences(line)) {
      if (CUSTOMER.test(s) || /^["“]/.test(s)) continue;
      const each = (re: RegExp, into: Hit[], keep: (m: RegExpMatchArray, before: string) => boolean = () => true) => {
        for (const m of s.matchAll(re)) {
          const who = person(m[1]);
          if (who && keep(m, s.slice(0, m.index))) into.push({ name: who, quote: cut(s, m.index! + m[0].indexOf(m[1])), raw: s });
        }
      };
      if (!ENDED.test(s)) {
        each(OUR_OWNER, owners);
        each(I_AM_OWNER, owners);
        each(OWNED_BY, owners, (_m, b) => !othersCompany(b) && !/\b(?:buildings?|property|house|home|restaurant|store|hotel|church|school),? [^,]{0,20}$/i.test(b) && !/\b(?:was|were|formerly|previously|originally|once|first)\s+(?:\w+\s+){0,2}$/i.test(b));
        each(OWNER_THEN_NAME, owners, (_m, b) => !PAST.test(b) && !RELATIVE.test(b.slice(-30)));
        // "President" alone could be of a club; "owner of" something else is a customer.
        each(NAME_THEN_OWNER, owners, (m, b) => (m[2] ? US_ANY.test(m[2]) : /owner/i.test(m[0])) && !PAST.test(b) && !RELATIVE.test(b.slice(-30)));
        each(NAME_OWNS, owners);
        if (I_OWN.test(s)) each(MY_NAME, owners);
      }
      each(BOUGHT, buyers, () => !/\bfrom (?:my|his|her|their)\b/.test(s));
      each(STARTED, founders, (_m, b) => !RELATIVE.test(b.slice(-40)));
      each(STARTED_BY, founders, (m) => !RELATIVE.test(m[0]));
      each(FOUNDER_OF_US, founders, (_m, b) => !PAST.test(b) && !RELATIVE.test(b.slice(-30)));
      each(STARTING_OWN, founders);
      ours.push(s);
    }
  }
  return { owners, buyers, founders, ours: ours.join("\n") };
}

/**
 * The owner, from everything read. Someone called the owner today beats a buyer, and a buyer beats a
 * founder. A buyer or founder counts only when it's recent (a year in the last 30) or the company still
 * writes about them in the present, with no sign of a later handover and nobody else in the same role.
 */
export function findOwner(pages: SitePage[], company: string, since: number | undefined, year: number): Owner | null {
  const read = pages.map((p) => ({ url: p.url, text: p.text, ...readPage(p.text, company) }));
  const all = (k: "owners" | "buyers" | "founders") => read.flatMap((p) => p[k].map((h) => ({ ...h, url: p.url })));
  const own = all("owners")[0];
  if (own) return { name: own.name, quote: own.quote, url: own.url };
  const text = pages.map((p) => p.text).join("\n");
  const ours = read.map((p) => p.ours).join("\n");
  const only = (hits: ReturnType<typeof all>, start: number | undefined) => {
    if (!hits.length || new Set(hits.map((h) => greetingName(h.name))).size !== 1) return null;
    const { name, quote, url } = hits[0];
    const still = new RegExp(`\\b${esc(greetingName(name))} (?:[A-Z][a-z]+ )?(?:is|are|has|have|holds|still|continues?|brings?|leads?|runs?|personally)\\b`).test(ours);
    return (start ? year - start <= RECENT : still) ? { name, quote, url } : null;
  };
  const buyers = all("buyers");
  if (buyers.length) return SOLD_ON.test(buyers.reduce((t, b) => t.replace(b.raw ?? "", ""), text)) ? null : only(buyers, Math.max(0, ...buyers.flatMap((b) => years(b.raw ?? ""))) || undefined);
  const founders = all("founders");
  const first = founders.flatMap((f) => years(f.raw ?? ""));
  return HANDED_ON.test(text) ? null : only(founders, first.length ? Math.min(...first) : since);
}

/** "Dan", or "Dan and Sue" for "Dan and Sue Hale". */
export function greetingName(owner: string): string {
  const m = owner.trim().match(/^(\S+)(?: [A-Z]\.)? (?:and|&) (\S+)(?: [A-Z]\.)? \S/);
  return m && FIRST.has(m[2].toLowerCase()) ? `${m[1]} and ${m[2]}` : owner.trim().split(/\s+/)[0];
}
