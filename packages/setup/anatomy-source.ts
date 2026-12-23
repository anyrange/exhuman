// Where the skull surfaces come from: single members of one dated ZIP, fetched by their byte ranges.
export const anatomyArchive = Object.freeze({
  url: 'https://dbarchive.biosciencedbc.jp/data/bodyparts3d/20130619/isa_BP3D_4.0_obj_99.zip',
  bytes: 142717267,
})

export interface AnatomyMember {
  /** What the editor calls it. */
  readonly name: string
  /** Its file in the archive, without the extension. */
  readonly id: string
  readonly offset: number
  readonly compressed: number
  /** The digest of the file once inflated. */
  readonly sha256: string
}

// BodyParts3D, © The Database Center for Life Science, CC BY 4.0.
// https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html
export const anatomyMembers: readonly AnatomyMember[] = [
  {
    name: 'leftSclera',
    id: 'FJ1317',
    offset: 3312514,
    compressed: 731942,
    sha256: '3c455a83af15ca6465a381370a1f50fe38b8fe1dded2d5218afc8dbb567813b4',
  },
  {
    name: 'rightSclera',
    id: 'FJ1368',
    offset: 7347754,
    compressed: 738718,
    sha256: '4496dc14776327963099d46a2c0d79fdb15071fde103ad573e43b432848834b0',
  },
  {
    name: 'ethmoid',
    id: 'FJ3199',
    offset: 122845429,
    compressed: 437272,
    sha256: '695b3068a1baa854723d94aa8351469d0b47f3fff076aec8bfb67234a3f74913',
  },
  {
    name: 'frontal',
    id: 'FJ3200',
    offset: 123282809,
    compressed: 295357,
    sha256: 'c1b6006a7512f12a5ced0a16bfd51d937599d48855aedb31b8329c22c6c4cbbf',
  },
  {
    name: 'leftLacrimal',
    id: 'FJ3265',
    offset: 127202301,
    compressed: 13114,
    sha256: '63a323409de37a396f5843d913582883ee010fb99b30bfb9c0829e19f1a9e306',
  },
  {
    name: 'leftMaxilla',
    id: 'FJ3269',
    offset: 127240010,
    compressed: 116808,
    sha256: '4b2fc7ca9807f2ff698356bd6db32d4eb784fd399c0aa14b032bb8c01ce34626',
  },
  {
    name: 'leftNasal',
    id: 'FJ3272',
    offset: 127381901,
    compressed: 9372,
    sha256: '3d2d6e0108168bea26afe6ecbc67ac071ac9d36554c779537d458a91beab6798',
  },
  {
    name: 'leftPalatine',
    id: 'FJ3273',
    offset: 127391381,
    compressed: 39750,
    sha256: '6cc647347d365728a110aecdeee0b04c7e2942e222f11943584114e5153739a4',
  },
  {
    name: 'leftZygoma',
    id: 'FJ3287',
    offset: 128484034,
    compressed: 30629,
    sha256: 'f980079df389bd6022ee8c62ee6a86fd7295a7de4df04c6c86161d05fec9404c',
  },
  {
    name: 'rightLacrimal',
    id: 'FJ3371',
    offset: 131493469,
    compressed: 14333,
    sha256: '35ad9b8362703d264d263b9ef3e748b7fa057102254793168a326f710191ab27',
  },
  {
    name: 'rightMaxilla',
    id: 'FJ3375',
    offset: 131531676,
    compressed: 116971,
    sha256: '57c6fc64a4de7ee70888609dae3e61304e6fafb0cbd103b40133e8f2dcb47f9c',
  },
  {
    name: 'rightNasal',
    id: 'FJ3378',
    offset: 131674255,
    compressed: 9265,
    sha256: '0f520a998385d99a6690ae1210ef772ff42668290f7cb9f680663d9ba859dd1c',
  },
  {
    name: 'rightPalatine',
    id: 'FJ3379',
    offset: 131683628,
    compressed: 37350,
    sha256: '1afc5cf78d1e04ba48644f19c2cf160cc2aaaf214c6a0b3701cd75ba5f27689e',
  },
  {
    name: 'rightZygoma',
    id: 'FJ3392',
    offset: 132725922,
    compressed: 31993,
    sha256: 'f57ad5a328448831906197c664eb6f867a5129686118ec13ad2fe266397af263',
  },
  {
    name: 'sphenoid',
    id: 'FJ3394',
    offset: 132958543,
    compressed: 171647,
    sha256: 'a26bc20212d6be9d94f59b9dd73f52fe243084542008041abe559e8eb1fe70aa',
  },
]
