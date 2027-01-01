import type { Rpc } from '@opencode/plugin'
import { id } from './ids.js'

const RUN_INPUT = {
  type: 'object',
  properties: { arg: { type: 'string' } },
  required: ['arg'],
  additionalProperties: false,
} as const

const RUN_OUTPUT = {
  type: 'object',
  properties: {
    status: { type: 'string', enum: ['ok', 'report', 'error'] },
    message: { type: 'string' },
  },
  required: ['status', 'message'],
  additionalProperties: false,
} as const

export type MagpieRpcResult = {
  status: 'ok' | 'report' | 'error'
  message: string
}

export const rpcDefinition = {
  id,
  methods: {
    run: { input: RUN_INPUT, output: RUN_OUTPUT },
  },
  events: {},
} as const satisfies Rpc.PortableDefinition
