import type { IAuthenticateGeneric, ICredentialTestRequest, ICredentialType, INodeProperties } from "n8n-workflow";

export class CallHumanApi implements ICredentialType {
  name = "callHumanApi";

  displayName = "CallHuman API";

  icon = { light: "file:callhuman.svg", dark: "file:callhuman.dark.svg" } as const;

  documentationUrl = "https://www.callhuman.es/docs/n8n";

  properties: INodeProperties[] = [
    {
      displayName: "API Key",
      name: "apiKey",
      type: "string",
      typeOptions: { password: true },
      default: "",
      required: true,
      placeholder: "e.g. ch_live_…",
      description: "Create one in your CallHuman dashboard under API keys",
    },
    {
      // Not shown: only to point the node at a test server.
      displayName: "API URL",
      name: "baseUrl",
      type: "hidden",
      default: "https://api.callhuman.es",
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: "generic",
    properties: { headers: { Authorization: "=Bearer {{$credentials.apiKey}}" } },
  };

  // Checks the key without placing a call.
  test: ICredentialTestRequest = {
    request: { baseURL: "={{$credentials.baseUrl}}", url: "/v1/project" },
  };
}
