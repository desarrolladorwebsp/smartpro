import { verify } from "./server.mjs";
const { domain, lastEventAt } = await verify();
console.log("Conexión verificada", domain, "Último evento", lastEventAt || "ninguno");
