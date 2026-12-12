import { Socket } from "node:net";
import { syncBuiltinESMExports } from "node:module";
import http from "node:http";
import https from "node:https";

function deny() {
  throw new Error("Outbound transport forbidden during offline replay");
}

globalThis.fetch = deny;
Socket.prototype.connect = deny;
http.request = http.get = https.request = https.get = deny;
syncBuiltinESMExports();
