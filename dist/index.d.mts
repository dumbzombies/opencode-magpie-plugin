type ModelMessages = {
  messages: {
    content: {
      type: string;
      id?: string;
    }[];
  }[];
};
/** Structural subset of the OpenCode V2 plugin API; the host supplies the runtime. */
type Registration = {
  dispose: () => Promise<void>;
};
type ProviderInfo = {
  id: string;
  name: string;
  activation: 'enabled';
  package: string;
  settings?: Record<string, unknown>;
  headers?: Record<string, string>;
};
type ModelInfo2 = {
  id: string;
  modelID: string;
  providerID: string;
  name: string;
  capabilities: {
    tools: boolean;
    input: readonly string[];
    output: readonly string[];
  };
  limit: {
    context: number;
    output: number;
  };
  variants: readonly {
    id: string;
    settings?: Record<string, unknown>;
  }[];
  status: 'active';
  enabled: boolean;
  time: {
    released: number;
  };
  cost: readonly {
    input: number;
    output: number;
    cache: {
      read: number;
      write: number;
    };
    tier?: {
      type: 'context';
      size: number;
    };
  }[];
  package?: string;
  settings?: Record<string, unknown>;
  headers?: Record<string, string>;
  body?: Record<string, unknown>;
};
type ProviderEditor = {
  add: (entry: {
    info: ProviderInfo;
    models: ModelInfo2[];
  }) => void;
};
type ToolEditor = {
  namespace: (entry: {
    name: string;
    description: string;
  }) => void;
  add: (tool: {
    name: string;
    description: string;
    input: Record<string, unknown>;
    options?: {
      namespace?: string;
      codemode?: boolean;
    };
    execute: (input: unknown, context: {
      signal: AbortSignal;
    }) => Promise<{
      content: string;
    }>;
  }) => void;
};
type SkillEditor = {
  add: (skill: {
    id: string;
    name: string;
    description: string;
    path: string;
    content: string;
  }) => void;
};
type CommandInvocation = {
  sessionID: string;
  prompt: {
    text?: string;
  } & Record<string, unknown>;
  delivery: 'steer' | 'queue';
};
type CommandDefinition = {
  name: string;
  description?: string;
  execute: (input: CommandInvocation) => Promise<void>;
};
type CommandEditor = {
  add: (definition: CommandDefinition) => void;
};
type SessionPromptInput = {
  sessionID: string;
  text: string;
  delivery: 'steer' | 'queue';
} & Record<string, unknown>;
type PluginContext = {
  /** Object-form plugin options from opencode.jsonc. Absent when the package is listed as a string. */
  options?: unknown;
  tool?: {
    transform: (callback: (editor: ToolEditor) => void) => Promise<Registration>;
  };
  skill?: {
    transform: (callback: (editor: SkillEditor) => void) => Promise<Registration>;
  };
  command?: {
    transform: (callback: (editor: CommandEditor) => void) => Promise<Registration>;
    reload: () => Promise<void>;
  };
  rpc?: {
    register: (definition: unknown, handlers: Record<string, (input: unknown) => Promise<unknown>>) => Promise<Registration>;
  };
  provider?: {
    transform: (callback: (editor: ProviderEditor) => void) => Promise<Registration>;
    reload: () => Promise<void>;
  };
  session: {
    hook: <Name extends keyof SessionHookEvents>(name: Name, callback: (event: SessionHookEvents[Name]) => Promise<void> | void, options?: {
      providerID?: string;
    }) => Promise<Registration>;
    prompt?: (input: SessionPromptInput) => Promise<unknown>;
  };
};
type SessionHookEvents = {
  'http.request': {
    sessionID: string;
    model: {
      providerID: string;
      id: string;
    };
    request: Request;
  };
  context: ModelMessages;
  compaction: ModelMessages;
  generate: ModelMessages;
  title: ModelMessages;
};
type Plugin2 = {
  id: string;
  setup: (ctx: PluginContext) => Promise<(() => Promise<void>) | void>;
};
declare const plugin: Plugin2;
export declare const setupPlugin: Plugin2['setup'];
export { plugin as default };