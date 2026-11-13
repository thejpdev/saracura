// Gera o par de chaves VAPID das notificações push (Web Push). Uso: npm run vapid
// Mostra as duas linhas para colar no .env da raiz. Não grava nada: o .env é seu.
import { generateKeyPairSync } from "node:crypto";

const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const priv = privateKey.export({ format: "jwk" });
// chave pública no formato que o navegador espera: ponto não comprimido (0x04 || x || y), em base64url
const ponto = Buffer.concat([Buffer.from([4]), Buffer.from(pub.x, "base64url"), Buffer.from(pub.y, "base64url")]);

console.log("Cole no .env da raiz (a privada nunca vai para o navegador nem para o git):\n");
console.log(`VAPID_PUBLIC_KEY=${ponto.toString("base64url")}`);
console.log(`VAPID_PRIVATE_KEY=${priv.d}`);
