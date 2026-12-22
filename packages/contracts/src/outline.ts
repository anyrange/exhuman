import * as Schema from 'effect/Schema'

export const OutlineBand = Schema.Struct({
  at: Schema.Finite.annotate({description: 'Height in the figure: 0 is its top, 1 its bottom'}),
  reference: Schema.Finite.annotate({description: "Width in the reference, in % of the figure's height"}),
  render: Schema.Finite.annotate({description: "Width in the render, in % of the figure's height"}),
  overlap: Schema.Finite.annotate({description: 'Shared share of the two outlines at this height, 0..1'}),
  parts: Schema.optionalKey(
    Schema.Struct({reference: Schema.Array(Schema.Finite), render: Schema.Array(Schema.Finite)}),
  ).annotate({
    description:
      'Where the outline falls into pieces (arm, torso, arm; or two legs): the width of each, left to right in the picture',
  }),
})
export const OutlineMatch = Schema.Struct({
  overlap: Schema.Finite.annotate({description: 'Shared area of both outlines, 0..1 (1 is identical)'}),
  bands: Schema.Array(OutlineBand),
})
