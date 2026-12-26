/**
 * The common ones, with words to search by. Any other emoji can be typed. Written as code points:
 * these are reactions people send, never interface icons.
 */
export const COMMON_EMOJI: readonly (readonly [string, string])[] = [
  ['\u{1f44d}', 'thumbs up yes agree'],
  ['\u{1f44e}', 'thumbs down no disagree'],
  ['\u{2764}\u{fe0f}', 'heart love'],
  ['\u{1f602}', 'laughing tears joy'],
  ['\u{1f600}', 'grinning happy'],
  ['\u{1f60a}', 'smile blush'],
  ['\u{1f609}', 'wink'],
  ['\u{1f60d}', 'heart eyes'],
  ['\u{1f914}', 'thinking'],
  ['\u{1f62e}', 'surprised wow'],
  ['\u{1f622}', 'crying sad'],
  ['\u{1f62d}', 'sobbing'],
  ['\u{1f605}', 'sweat smile relief'],
  ['\u{1f643}', 'upside down'],
  ['\u{1f60e}', 'cool sunglasses'],
  ['\u{1f634}', 'sleeping tired'],
  ['\u{1f92f}', 'mind blown'],
  ['\u{1f973}', 'party celebrate'],
  ['\u{1f62c}', 'grimace awkward'],
  ['\u{1f644}', 'eye roll'],
  ['\u{1f389}', 'tada celebrate'],
  ['\u{1f680}', 'rocket launch ship'],
  ['\u{1f525}', 'fire hot'],
  ['\u{2728}', 'sparkles new'],
  ['\u{2b50}', 'star'],
  ['\u{1f4af}', 'hundred'],
  ['\u{2705}', 'check done tick'],
  ['\u{274c}', 'cross no wrong'],
  ['\u{2753}', 'question'],
  ['\u{2757}', 'exclamation important'],
  ['\u{26a0}\u{fe0f}', 'warning'],
  ['\u{1f440}', 'eyes looking'],
  ['\u{1f64f}', 'thanks please pray'],
  ['\u{1f44f}', 'clap applause'],
  ['\u{1f64c}', 'raised hands hooray'],
  ['\u{1f4aa}', 'muscle strong'],
  ['\u{1f91d}', 'handshake deal'],
  ['\u{1f44b}', 'wave hello bye'],
  ['\u{1f44c}', 'ok'],
  ['\u{270c}\u{fe0f}', 'victory peace'],
  ['\u{1f937}', 'shrug'],
  ['\u{1f926}', 'facepalm'],
  ['\u{1f4a1}', 'idea bulb'],
  ['\u{1f41b}', 'bug'],
  ['\u{1f6e0}\u{fe0f}', 'tools fix'],
  ['\u{1f4cc}', 'pin'],
  ['\u{1f4dd}', 'memo note'],
  ['\u{1f4c5}', 'calendar date'],
  ['\u{23f3}', 'hourglass waiting'],
  ['\u{2615}', 'coffee'],
  ['\u{1f355}', 'pizza'],
  ['\u{1f370}', 'cake'],
  ['\u{1f37a}', 'beer'],
  ['\u{1f382}', 'birthday'],
  ['\u{2795}', 'plus one add'],
]

/** The ones a phone offers in one row, before the rest. */
export const QUICK_EMOJI = [
  '\u{1f44d}',
  '\u{2764}\u{fe0f}',
  '\u{1f602}',
  '\u{1f389}',
  '\u{1f440}',
  '\u{2705}',
]

/** Those with a name like this one. */
export const emojiNamed = (q: string) => {
  const wanted = q.trim().toLowerCase()
  return COMMON_EMOJI.filter(([, words]) => words.includes(wanted))
}
