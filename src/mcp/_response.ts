type McpResponse = {
  status_code: number;
  headers?: Record<string, string>;
  body: unknown;
};

export function mcpTextResponse(result: unknown, indent = 2): McpResponse {
  return {
    status_code: 200,
    body: {
      content: [{ type: "text", text: JSON.stringify(result, null, indent) }],
    },
  };
}

export function mcpPlainTextResponse(text: string): McpResponse {
  return {
    status_code: 200,
    body: {
      content: [{ type: "text", text }],
    },
  };
}

export function mcpErrorResponse(
  statusCode: number,
  error: string,
): McpResponse {
  return { status_code: statusCode, body: { error } };
}

export function mcpFeatureDisabledResponse(message: string): McpResponse {
  return {
    status_code: 200,
    body: {
      content: [{ type: "text", text: message }],
    },
  };
}

export function mcpFailedResponse(text: string): McpResponse {
  return {
    status_code: 200,
    body: {
      content: [{ type: "text", text }],
      isError: true,
    },
  };
}
