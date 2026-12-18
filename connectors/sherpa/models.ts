// The files of the models, from Hugging Face. Parakeet and Pocket have the licence CC-BY-4.0, and DPDFNet has Apache-2.0.

import type { Files } from "@mixion/speech/download";

/** Speech to text, for English, by NVIDIA. */
export const PARAKEET: Files = {
  folder: "parakeet-tdt-0.6b-v2-int8",
  from: "https://huggingface.co/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8/resolve/84b478d541cdbf0c296a7ab5f1e20a6f8f998114",
  files: [
    { path: "encoder.int8.onnx", size: 652_282_309, sha256: "92a10bd9c23936ea0566c29f963bc57c2a5df4261b6a8921c39abea66557ca8b" },
    { path: "decoder.int8.onnx", size: 7_257_753, sha256: "4d097bae3bac5c96018d5293ba39f1b657296102b142affda40378f38b020f41" },
    { path: "joiner.int8.onnx", size: 1_739_080, sha256: "77a29f3e5ac7d37074e0af465391b80f314015d5b97f0f90c6c7767f1d56f428" },
    { path: "tokens.txt", size: 9384, sha256: "ec182b70dd42113aff6c5372c75cac58c952443eb22322f57bbd7f53977d497d" },
  ],
};

/** Removes noise, by Ceva. */
export const DPDFNET: Files = {
  folder: "dpdfnet8-48khz-hr",
  from: "https://huggingface.co/Ceva-IP/DPDFNet/resolve/dd6818d00f50c836fed43a6243ebe49116de5964",
  files: [{ path: "onnx/dpdfnet8_48khz_hr.onnx", size: 14_857_107, sha256: "7b3afbb260a08fe9af3d16e3bda992971be1e7e951d1dee7c2d235f5c43f5631" }],
};

/** Text to speech, for English, by Kyutai. */
export const POCKET: Files = {
  folder: "pocket-tts-int8-2026-01-26",
  from: "https://huggingface.co/csukuangfj2/sherpa-onnx-pocket-tts-int8-2026-01-26/resolve/4145e1e8ec6c81dc73a28641c6ab031ab57ea5b3",
  files: [
    { path: "lm_main.int8.onnx", size: 76_341_079, sha256: "bfc0c7e7e3d72864fa3bb2ee499f62f21ddc1474b885f5f3ca570f8be73e787e" },
    { path: "encoder.onnx", size: 72_713_165, sha256: "e8f2f6d301ffb96e398b138a7dc6d3038622d236044636b73d920bab85890260" },
    { path: "decoder.int8.onnx", size: 22_693_618, sha256: "12b0857402d31aead94df19d6783b4350d1f740e811f3a3202c70ad89ae11eea" },
    { path: "text_conditioner.onnx", size: 16_388_343, sha256: "0b84e837d7bfaf2c896627b03e3f080320309f37f4fc7df7698c644f7ba5e6b1" },
    { path: "lm_flow.int8.onnx", size: 9_962_530, sha256: "8d627d235c44a597da908e1085ebe241cbbe358964c502c5a5063d18851a5529" },
    { path: "token_scores.json", size: 123_616, sha256: "5be2f278caf9b9800741f0fd82bff677f4943ec764c356f907213434b622d958" },
    { path: "vocab.json", size: 69_478, sha256: "6fb646346cf931016f70c4921aab0900ce7a304b893cb02135c74e294abfea01" },
    // The voice that is used when none has been chosen.
    { path: "test_wavs/bria.wav", size: 2_152_986, sha256: "4ff24b228cd0e44e9174689ce5c4aa8c00a570554aed39044cb76d9640e6896d" },
  ],
};
