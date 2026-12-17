// What the models need, and from where. All of it has fixed versions (DESIGN 14.14).

import type { Files } from "@mixion/speech/download";

const VERSION = "pocket-tts-3.3.0";
const RELEASE = "https://github.com/kyutai-labs/pocket-tts/releases/download/v4.0.1";
/** The models for everybody, which cannot copy voices. */
const OPEN = "https://huggingface.co/kyutai/pocket-tts-without-voice-cloning/resolve/a7056f505a4a8ca72d8b5fb1440071d6f1a35739/languages";
/** Those for people who have accepted the terms. */
const WITH_TERMS = "https://huggingface.co/kyutai/pocket-tts/resolve/db04f0e653473e5c7333c69686ac92b7460b0c1d/languages";
export const TERMS = "huggingface.co/kyutai/pocket-tts";

export interface Variant {
  /** Also the name of its folder, and of its file in configs/. */
  key: string;
  name: string;
  priority: number;
  /** What is needed in any case: what knows words, and the voice Alba. */
  common: Files;
  tokenizer: string;
  open: Files;
  withTerms: Files;
}

export const VOICE = "embeddings/alba.safetensors";
export const MODEL = "model.safetensors";

export const VARIANTS: Variant[] = [
  {
    key: "100m",
    name: "Pocket 100M",
    priority: 50,
    tokenizer: "tokenizer.json",
    common: {
      folder: "common",
      from: `${OPEN}/english`,
      files: [
        { path: "tokenizer.json", size: 245_020, sha256: "f498428e1eafee50492f7be13dc9bfafcfc12e508cd0eb1b01c92ecd5d8c6687" },
        { path: VOICE, size: 6_244_152, sha256: "5850f417028fb2bf6de31e5e395e56ee7a21ac0e52ef31aebd4a6a2847d72e9c" },
      ],
    },
    open: {
      folder: "open",
      from: `${OPEN}/english`,
      files: [{ path: MODEL, size: 219_029_196, sha256: "4c56cbd171c63e8a26ea61f5d48b8a0cd8f3c51f4652c0ab9a19bfcced8c931d" }],
    },
    withTerms: {
      folder: "with-terms",
      from: `${WITH_TERMS}/english`,
      files: [{ path: MODEL, size: 219_029_196, gitId: "d7267b161b5a8c2d35f0e585d238e000df899deb" }],
    },
  },
  {
    key: "18m",
    name: "Pocket 18M",
    priority: 45,
    tokenizer: "tokenizer.model",
    common: {
      folder: "common",
      from: `${OPEN}/english_18m_2026-10`,
      files: [
        { path: "tokenizer.model", size: 59_339, sha256: "d461765ae179566678c93091c5fa6f2984c31bbe990bf1aa62d92c64d91bc3f6" },
        { path: VOICE, size: 4_163_992, sha256: "11554cbe9f3d3a3e10722932df9952bb44928e534f7af3200524659166b5627a" },
      ],
    },
    open: {
      folder: "open",
      from: `${OPEN}/english_18m_2026-10`,
      files: [{ path: MODEL, size: 111_728_528, sha256: "599329dcea2f2a8d17b575e1c6e11b78822453c9073040d55c26faadf4883188" }],
    },
    withTerms: {
      folder: "with-terms",
      from: `${WITH_TERMS}/english_18m_2026-10`,
      files: [{ path: MODEL, size: 111_728_528, gitId: "95745dce018fc732b9aa6ab6b4bcac272b740528" }],
    },
  },
];

const ARCHIVES: Record<string, { name: string; size: number; sha256: string }> = {
  "win32-x64": { name: "x86_64-pc-windows-msvc.zip", size: 7_914_990, sha256: "98753041f2e65744b989776f87bccb93f1f574a08afe1890c5427ec94cd6309c" },
  "linux-x64": { name: "x86_64-unknown-linux-gnu.tar.gz", size: 8_641_335, sha256: "9abff0aa138a804e44052952d8c3bdaae247fb267ca8f4b83fe178897d1a0559" },
  "linux-arm64": { name: "aarch64-unknown-linux-gnu.tar.gz", size: 8_172_287, sha256: "2b9a727bffd86ea6d73370d675cbd91a7db118f11b7f5a60343c2d5da12b187a" },
  "darwin-x64": { name: "x86_64-apple-darwin.tar.gz", size: 8_376_592, sha256: "f04baa94d4fc47a689cc9f11ca2b0ba869dc002f9e78e15d387c6ecaeb1d654b" },
  "darwin-arm64": { name: "aarch64-apple-darwin.tar.gz", size: 7_696_220, sha256: "ee9ca6c7c000ee72c5846e3a8ba01d08f56636d94a614d2259c3f12b8fd69afa" },
};

export interface Program {
  archive: Files;
  /** Where it is when the archive has been unpacked. */
  path: string;
}

/** Null if there is none for this machine. */
export function programFor(platform = process.platform as string, arch = process.arch as string): Program | null {
  const archive = ARCHIVES[`${platform}-${arch}`];
  if (!archive) return null;
  const { name, ...known } = archive;
  const folder = `${VERSION}-${name.replace(/\.(zip|tar\.gz)$/, "")}`;
  return {
    archive: { folder: "archive", from: RELEASE, files: [{ path: `${VERSION}-${name}`, ...known }] },
    path: `${folder}/pocket-tts${platform === "win32" ? ".exe" : ""}`,
  };
}
