import forge from "node-forge";
import { readFileSync, existsSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { pdflibAddPlaceholder } from "@signpdf/placeholder-pdf-lib";
import { P12Signer } from "@signpdf/signer-p12";
import { SignPdf } from "@signpdf/signpdf";
import { randomBytes } from "node:crypto";

export function signing(dir, store, env) {
  let p12, passphrase;
  if (env.SIGNING_P12) {
    p12 = readFileSync(env.SIGNING_P12);
    passphrase = env.SIGNING_PASSWORD || "";
  } else {
    const path = join(dir, "local-signer.enc");
    passphrase = store.derive("signing-password").toString("hex");
    if (existsSync(path))
      p12 = store.decrypt(readFileSync(path), "local-signer");
    else {
      const { pki, pkcs12, asn1, md } = forge;
      const keys = pki.rsa.generateKeyPair(2048);
      const cert = pki.createCertificate();
      cert.publicKey = keys.publicKey;
      cert.serialNumber = "01" + randomBytes(16).toString("hex");
      cert.validity.notBefore = new Date(Date.now() - 60000);
      cert.validity.notAfter = new Date(Date.now() + 365 * 86400_000);
      const attrs = [
        { name: "commonName", value: "Flow DocuGen local test signer" },
      ];
      cert.setSubject(attrs);
      cert.setIssuer(attrs);
      cert.setExtensions([
        { name: "keyUsage", digitalSignature: true, nonRepudiation: true },
      ]);
      cert.sign(keys.privateKey, md.sha256.create());
      p12 = Buffer.from(
        asn1
          .toDer(
            pkcs12.toPkcs12Asn1(keys.privateKey, [cert], passphrase, {
              algorithm: "3des",
            }),
          )
          .getBytes(),
        "binary",
      );
      writeFileSync(path, store.encrypt(p12, "local-signer"), {
        flag: "wx",
        mode: 0o600,
      });
    }
  }
  return async (bytes) => {
    const pdfDoc = await PDFDocument.load(bytes, { updateMetadata: false });
    pdflibAddPlaceholder({
      pdfDoc,
      reason: "Document issuance",
      contactInfo: "",
      name: "Flow DocuGen",
      location: "",
      signatureLength: 16384,
    });
    return new SignPdf().sign(
      Buffer.from(await pdfDoc.save({ useObjectStreams: false })),
      new P12Signer(p12, { passphrase }),
    );
  };
}
