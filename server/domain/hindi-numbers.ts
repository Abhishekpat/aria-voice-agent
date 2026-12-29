// Hindi has a separate word for every number up to 99, and people read phone digits in pairs:
// "तैंतालीस इक्कीस" is 43 21. Spellings are the common ones from speech-to-text output.
const LIST = `
10 दस das|11 ग्यारह gyarah gyaarah|12 बारह barah baarah|13 तेरह terah|14 चौदह chaudah|15 पंद्रह पन्द्रह pandrah|16 सोलह solah|17 सत्रह satrah|18 अठारह atharah|19 उन्नीस unnis
20 बीस bees bis|21 इक्कीस ikkis ikkees|22 बाईस बाइस bais baees|23 तेईस तेइस teis tees|24 चौबीस chaubis chaubees|25 पच्चीस pachis pachchis pachees|26 छब्बीस chabbis chhabbis|27 सत्ताईस सत्ताइस sattais|28 अट्ठाईस अठाईस अट्ठाइस athais atthais|29 उनतीस उन्तीस untis
30 तीस tis|31 इकतीस इकत्तीस iktis|32 बत्तीस battis|33 तैंतीस तेंतीस taintis tentis|34 चौंतीस chauntis|35 पैंतीस paintis|36 छत्तीस chattis chhattis|37 सैंतीस saintis|38 अड़तीस adtis artis|39 उनतालीस उन्तालीस untalis
40 चालीस chalis chalees|41 इकतालीस iktalis|42 बयालीस बियालीस bayalis|43 तैंतालीस तेंतालीस taintalis taintaalis tentalis|44 चौंतालीस चवालीस चौवालीस chauntalis chawalis|45 पैंतालीस paintalis paintaalis|46 छियालीस छयालीस chiyalis|47 सैंतालीस saintalis saintaalis|48 अड़तालीस adtalis artalis|49 उनचास उन्चास unchas
50 पचास pachas pachaas|51 इक्यावन ikyavan|52 बावन bavan bawan|53 तिरपन तिरेपन tirpan|54 चौवन chauvan|55 पचपन pachpan|56 छप्पन chappan chhappan|57 सत्तावन sattavan|58 अट्ठावन अठावन athavan atthavan|59 उनसठ unsath
60 साठ saath|61 इकसठ iksath|62 बासठ basath|63 तिरसठ तिरेसठ tirsath|64 चौंसठ चौसठ chausath chaunsath|65 पैंसठ painsath|66 छियासठ छयासठ chiyasath|67 सड़सठ sadsath sarsath|68 अड़सठ adsath arsath|69 उनहत्तर unhattar
70 सत्तर sattar|71 इकहत्तर ikhattar|72 बहत्तर bahattar|73 तिहत्तर tihattar|74 चौहत्तर chauhattar|75 पचहत्तर pachhattar pachattar|76 छिहत्तर chihattar|77 सतहत्तर satahattar sathattar|78 अठहत्तर athahattar athhattar|79 उन्यासी उनासी unyasi unasi
80 अस्सी assi|81 इक्यासी ikyasi|82 बयासी bayasi|83 तिरासी tirasi|84 चौरासी chaurasi|85 पचासी pachasi|86 छियासी chiyasi|87 सत्तासी सतासी sattasi satasi|88 अट्ठासी अठासी athasi atthasi|89 नवासी navasi
90 नब्बे nabbe|91 इक्यानवे इक्यानबे ikyanve|92 बानवे बानबे banve|93 तिरानवे तिरानबे tiranve|94 चौरानवे चौरानबे chauranve|95 पचानवे पंचानवे pachanve|96 छियानवे छियानबे chiyanve|97 सत्तानवे सत्तानबे sattanve|98 अट्ठानवे अठानवे atthanve athanve|99 निन्यानवे निन्यानबे ninyanve
`;

export const HINDI_TWO_DIGIT: Record<string, string> = {};
for (const entry of LIST.trim().split(/[|\n]/)) {
  const [value, ...spellings] = entry.trim().split(" ");
  for (const word of spellings) HINDI_TWO_DIGIT[word.normalize("NFC")] = value!;
}
/**
 * Spellings used for two different numbers: "saath" is 7 or 60, "tees" is 23 or 30.
 * Hearing one makes the whole number unusable, so Aria asks again instead of guessing.
 */
export const AMBIGUOUS_NUMBERS = new Set(["saath", "tees"]);
for (const word of AMBIGUOUS_NUMBERS) delete HINDI_TWO_DIGIT[word];
