// src/ids.ts
const id = "magpie.providers";
const SERVER_ID = id;
const TUI_ID = `${id}.tui`;
const rpcDefinition = {
	id,
	methods: { run: {
		input: {
			type: "object",
			properties: { arg: { type: "string" } },
			required: ["arg"],
			additionalProperties: false
		},
		output: {
			type: "object",
			properties: {
				status: {
					type: "string",
					enum: [
						"ok",
						"report",
						"error"
					]
				},
				message: { type: "string" }
			},
			required: ["status", "message"],
			additionalProperties: false
		}
	} },
	events: {}
};
export { SERVER_ID, TUI_ID, id, rpcDefinition };
