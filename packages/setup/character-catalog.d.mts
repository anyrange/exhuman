// Setup and engine host callers read the character catalog contract directly.
export interface CharacterPackageSource {
  readonly name: string
  readonly pack: string
  readonly compressed: number
  readonly [key: string]: unknown
}

export interface CharacterPackage {
  readonly id: string
  readonly title: string
  readonly use: string
  readonly publisher: string
  readonly license: string
  readonly terms: string
  readonly url: string
  readonly route: string
  readonly sources: readonly CharacterPackageSource[]
  readonly outputs: readonly string[]
  readonly bytes: number
  readonly revision: string
}

export declare const characterBase: string
export declare function characterRoute(id: string): string
export declare const sourceHost: string
export declare const revision: string
export declare const sourceManifest: string
export declare const generatedKeys: Map<string, string>
export declare const characterPackages: Readonly<Record<string, CharacterPackage>>
export declare const characterRoutes: Map<string, string[]>
export declare const managedFolder: string
export declare const requiredKeys: readonly string[]
export declare function missingCharacter(present: Iterable<string>): string[]
export declare function characterInstallSize(items: readonly CharacterPackage[]): number
