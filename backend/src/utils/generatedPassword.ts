import { randomInt } from "node:crypto";

/** 240 plain words a young pupil can copy from a slip. Three of them and five digits give about 37 bits, behind sign-in limits. */
export const PASSWORD_WORDS = (
  "acorn amber anchor animal ankle apple april arrow autumn badge baker ball bamboo banana barn basket beach bean bell berry " +
  "bird blanket blossom blue boat book bottle bowl bread brick bridge bright bronze brook broom brother brown bucket butter button " +
  "cabin cactus cake camel camera candle canoe carpet carrot castle cattle cedar chalk cherry circle citrus cloud clover coast cobalt " +
  "coconut comet copper coral corn cotton cricket crown cup daisy dance desert diamond dolphin donkey door dragon drum duck " +
  "eagle earth echo elbow ember emerald engine falcon farm feather fence field finch fire flag flame flower flute forest fossil " +
  "fountain fox friend frost fruit garden gate giraffe glass globe goat gold grape grass green guitar hammer harbor harvest hat " +
  "hazel hill honey horse house igloo indigo iron island ivory jacket jasmine jelly jewel jungle kettle kite kitten ladder lake " +
  "lamp lantern leaf lemon lily lion lizard lotus magnet mango maple marble market meadow melon metal milk mirror moon morning " +
  "mountain music nectar needle nest north notebook oasis ocean olive onion orange orchard otter owl paddle paint palm panda paper " +
  "parrot path peach peanut pearl pebble pencil pepper piano pillow pilot pine planet plum pocket pond potato prairie pumpkin purple " +
  "puzzle quartz quill rabbit radio rain rainbow raven reed ribbon rice river robin rocket rope rose ruby saddle sail salt sand " +
  "school season seed shadow sheep shell shine silver sister sky snow soccer song south spoon spring star stone storm summer"
).split(" ");

// 0, 1 and 7 are left out: they are easily misread on a printed slip.
const DIGITS = "2345689";

/** Three words and five digits, for example "river-mango-tiger-48352". Uses the system's secure random source. */
export function generatePupilPassword() {
  const words = Array.from({ length: 3 }, () => PASSWORD_WORDS[randomInt(PASSWORD_WORDS.length)]);
  const digits = Array.from({ length: 5 }, () => DIGITS[randomInt(DIGITS.length)]).join("");
  return `${words.join("-")}-${digits}`;
}

/** A batch in which no two passwords are the same. */
export function generatePupilPasswords(count: number) {
  const passwords = new Set<string>();
  while (passwords.size < count) passwords.add(generatePupilPassword());
  return [...passwords];
}
