#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildMcpServer } from "./tools.js";

const server = buildMcpServer();
await server.connect(new StdioServerTransport());
