// JSON Schema → palette form → command input, against real schema shapes.
import assert from 'node:assert/strict'
import {test} from 'vite-plus/test'
import {buildInput, fieldsFromSchema, valuesFromInput} from '../src/lib/schema-form.ts'
import type {JsonSchema} from '../src/api/types.ts'

// Shapes as produced by zod's toJSONSchema for exhuman commands.
const bodySet: JsonSchema = {
  type: 'object',
  properties: {
    values: {
      type: 'object',
      propertyNames: {type: 'string'},
      additionalProperties: {type: 'number'},
      description: 'Control key → value',
    } as JsonSchema,
    pin: {type: 'array', items: {type: 'string'}},
    force: {type: 'boolean', default: false},
  },
  required: ['values', 'force'],
}
const backdrop: JsonSchema = {
  type: 'object',
  properties: {
    color: {
      anyOf: [
        {type: 'string', pattern: '^#[0-9a-fA-F]{6}$'},
        {type: 'string', const: 'none'},
      ],
    },
  },
  required: ['color'],
}
const render: JsonSchema = {
  type: 'object',
  properties: {
    view: {type: 'string', default: 'front'},
    width: {type: 'integer', minimum: 64, maximum: 4096, default: 768},
    background: {type: 'string', pattern: '^#[0-9a-fA-F]{6}$'},
    camera: {type: 'object', properties: {position: {type: 'array', items: {type: 'number'}}}},
    format: {type: 'string', enum: ['glb', 'obj']},
  },
}

test('fields carry kind, requiredness, defaults and ranges', () => {
  const fields = fieldsFromSchema(bodySet)
  assert.deepEqual(
    fields.map(f => [f.key, f.kind, f.required]),
    [
      ['values', 'record', true],
      ['pin', 'list', false],
      ['force', 'boolean', false],
    ],
  )
  const r = Object.fromEntries(fieldsFromSchema(render).map(f => [f.key, f]))
  assert.equal(r.width!.kind, 'integer')
  assert.equal(r.width!.min, 64)
  assert.equal(r.width!.defaultValue, 768)
  assert.equal(r.background!.kind, 'color')
  assert.equal(r.camera!.kind, 'json')
  assert.deepEqual(r.format!.options, ['glb', 'obj'])
  const color = fieldsFromSchema(backdrop)[0]!
  assert.equal(color.kind, 'string')
  assert.deepEqual(color.options, ['none'], 'a union with a literal suggests the literal')
})

test('raw values become a typed input; empty optional fields are left out', () => {
  const fields = fieldsFromSchema(bodySet)
  const {input, errors} = buildInput(fields, {values: 'waist=64, height=170.5', pin: 'hip, chest', force: undefined})
  assert.deepEqual(errors, {})
  assert.deepEqual(input, {values: {waist: 64, height: 170.5}, pin: ['hip', 'chest']})
  assert.deepEqual(buildInput(fields, {values: '{"waist": 60}'}).input, {values: {waist: 60}})
})

test('invalid and missing values are reported per field', () => {
  const r = fieldsFromSchema(render)
  const {errors} = buildInput(r, {width: '12.5', background: 'red', camera: '{"position":[0,1,2]}'})
  assert.equal(errors.width, 'expects a whole number')
  assert.equal(errors.background, 'expects a #RRGGBB color')
  assert.equal(buildInput(fieldsFromSchema(bodySet), {}).errors.values, 'required')
  assert.equal(
    buildInput(fieldsFromSchema(bodySet), {values: 'waist'}).errors.values,
    'expects key=value pairs, got "waist"',
  )
})

test('an example input prefills the form and builds back to the same input', () => {
  const fields = fieldsFromSchema(bodySet)
  const example = {values: {height: 172, waist: 66}, pin: ['height']}
  assert.deepEqual(buildInput(fields, valuesFromInput(fields, example)).input, example)
  const r = fieldsFromSchema(render)
  const cam = {camera: {position: [0, 1.6, 0.6]}, width: 512}
  assert.deepEqual(buildInput(r, valuesFromInput(r, cam)).input, cam)
})
