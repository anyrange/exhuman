import {parse} from 'acorn'
import type {
  ExportNamedDeclaration,
  Expression,
  Identifier,
  Literal,
  Pattern,
  SpreadElement,
  VariableDeclaration,
} from 'acorn'

// Private pack tables are data. Never import or evaluate JavaScript from a picked folder.
function value(node: Expression | Pattern | SpreadElement): unknown {
  switch (node.type) {
    case 'Literal':
      if (node.regex || node.bigint) break
      return node.value
    case 'UnaryExpression':
      if (node.operator === '-' && node.argument.type === 'Literal') return -(node.argument.value as number)
      break
    case 'ArrayExpression':
      // TODO(port): a hole (`[1, , 2]`) reaches value(null) and throws a TypeError instead of
      // 'Expected literal table data'. The table is still rejected.
      return (node.elements as Array<Expression | SpreadElement>).map(value)
    case 'ObjectExpression':
      return Object.fromEntries(
        node.properties.map(p => {
          if (p.type !== 'Property' || p.computed || p.kind !== 'init' || p.shorthand || p.method)
            throw Error('Invalid table property')
          return [(p.key as Identifier).name ?? (p.key as Literal).value, value(p.value)]
        }),
      )
    case 'CallExpression': {
      const c = node.callee
      if (
        c.type === 'MemberExpression' &&
        !c.computed &&
        (c.object as Identifier).name === 'Object' &&
        (c.property as Identifier).name === 'freeze' &&
        node.arguments.length === 1
      )
        return Object.freeze(value(node.arguments[0]))
    }
  }
  throw Error('Expected literal table data')
}

export function parseTable(key: string, input: string): Record<string, unknown> {
  if (key.endsWith('.json')) return JSON.parse(input)
  const entries = parse(input, {ecmaVersion: 2022, sourceType: 'module'}).body.map(statement => {
    const d = (statement as ExportNamedDeclaration).declaration as VariableDeclaration | null | undefined
    if (statement.type !== 'ExportNamedDeclaration' || d?.kind !== 'const' || d.declarations.length !== 1)
      throw Error('Invalid generated table ' + key)
    const {id, init} = d.declarations[0]
    if (id.type !== 'Identifier' || !init) throw Error('Invalid generated table ' + key)
    return [id.name, value(init)]
  })
  return Object.fromEntries(entries)
}
