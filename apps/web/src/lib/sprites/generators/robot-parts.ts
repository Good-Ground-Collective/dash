type Part = readonly string[];
type PartChoices = readonly [Part, ...Part[]];

/** The choices for each part a robot is built from. */
export interface RobotParts {
  antennae: PartChoices;
  heads: PartChoices;
  eyes: PartChoices;
  mouths: PartChoices;
  earBolts: PartChoices;
  bodies: PartChoices;
}

/** The parts a robot is assembled from. Each part covers the left half of the sprite and is mirrored across the middle. */
export const robotParts: RobotParts = {
  antennae: [
    ['', '', ''],
    ['......#', '......#', '......#'],
    ['.....##', '......#', '......#'],
    ['..#....', '..#....', '..#....'],
  ],
  heads: [
    [
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
    ],
    [
      '.####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '.####',
    ],
    [
      '..###',
      '.####',
      '#####',
      '#####',
      '#####',
      '#####',
      '#####',
      '.####',
      '..###',
    ],
  ],
  eyes: [
    ['..e..', '..e..'],
    ['.ee..', '.ee..'],
    ['eeeee', '.....'],
    ['....e', '....e'],
  ],
  mouths: [['m.m.m'], ['.mmmm'], ['....m'], ['mmmmm']],
  earBolts: [[''], ['.#'], ['.#', '.#', '.#'], ['##']],
  bodies: [
    ['..#####', '..#####'],
    ['...####', '...####'],
    ['...####', '..##...'],
  ],
};
