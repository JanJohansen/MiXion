"""The program that has OmniVoice, and reads aloud. It talks with MiXion through its input and
output, see packages/speech/src/messages.ts.

With --pretend, it makes silence without any model, for tests.
"""

import json
import os
import queue
import struct
import sys
import threading

# Only we may write to the real output. What libraries print goes to the log.
OUTPUT = os.fdopen(os.dup(sys.stdout.fileno()), "wb")
os.dup2(sys.stderr.fileno(), sys.stdout.fileno())
INPUT = sys.stdin.buffer

OWN_VOICE = "Hello, I am the voice of this house. I read aloud what you ask me for, at any time of the day."


def send(message, data=b""):
    text = json.dumps(message).encode()
    OUTPUT.write(struct.pack("<II", len(text), len(data)) + text + data)
    OUTPUT.flush()


def read():
    """The next message, or None when MiXion is gone."""
    head = INPUT.read(8)
    if len(head) < 8:
        return None
    text, data = struct.unpack("<II", head)
    message = json.loads(INPUT.read(text))
    return message, INPUT.read(data)


class Pretended:
    rate = 24000

    def speak(self, text, voice):
        return b"\0\0" * (self.rate // 10)

    def learn(self, voice):
        with open(voice["keep"] + ".pretended", "w") as file:
            file.write(voice["text"])


class OmniVoice:
    def __init__(self, model, folder):
        import torch
        from omnivoice import OmniVoice as Model
        from omnivoice import VoiceClonePrompt

        if not torch.cuda.is_available():
            raise RuntimeError("This Python has no PyTorch that can use the graphics card")
        use_fast_norm()
        self.torch = torch
        self.Prompt = VoiceClonePrompt
        self.model = Model.from_pretrained(model, device_map="cuda", dtype=torch.float16, attn_implementation="sdpa")
        self.rate = self.model.sampling_rate
        self.folder = folder
        self.voices = {}
        # Without a voice it would have another one in each sentence, so it makes one and keeps it.
        own = self.remember("", os.path.join(folder, "own-voice.1.pt"), self.make_own_voice)
        self.generate("Yes.", own, {})  # The first time is slower.

    def make_own_voice(self):
        self.torch.manual_seed(7)
        audio = self.model.generate(text=OWN_VOICE, num_step=32, language="en")[0]
        sample = self.torch.from_numpy(audio).reshape(1, -1).float()
        return self.model.create_voice_clone_prompt((sample, self.rate), ref_text=OWN_VOICE)

    def remember(self, name, path, make):
        """What has been worked out about a voice: from memory, from the file, or made now."""
        prompt = self.voices.get(name)
        if prompt is None and os.path.exists(path):
            try:
                prompt = self.Prompt.load(path)
            except Exception as error:
                print(f"{path} is made again: {error}", file=sys.stderr)
        if prompt is None:
            prompt = make()
            prompt.save(path + ".part")
            os.replace(path + ".part", path)
        self.voices[name] = prompt
        return prompt

    def prompt_of(self, voice):
        if not voice:
            return self.voices[""]
        # An empty text, and not None: without one it would load another model to write it.
        make = lambda: self.model.create_voice_clone_prompt(voice["sample"], ref_text=voice["text"] or "")
        return self.remember(voice["id"], voice["keep"] + ".omnivoice.1.pt", make)

    def generate(self, text, prompt, settings):
        with self.torch.inference_mode():
            return self.model.generate(
                text=text,
                voice_clone_prompt=prompt,
                num_step=int(settings.get("steps", 12)),
                guidance_scale=float(settings.get("guidance", 2)),
                speed=float(settings.get("speed", 1)),
                language="en",
            )[0]

    def speak(self, text, voice):
        audio = self.generate(text, self.prompt_of(voice), (voice or {}).get("settings", {}))
        return (audio.clip(-1, 1) * 32767).astype("<i2").tobytes()

    def learn(self, voice):
        self.prompt_of(voice)


def use_fast_norm():
    """The model hands thousands of small operations to the card, which takes longer than to compute
    them. This does one of them in one step instead of six, and speech is made in a third less time."""
    try:
        import torch.nn.functional as F
        from transformers.models.qwen3.modeling_qwen3 import Qwen3RMSNorm

        def forward(self, x):
            return F.rms_norm(x, (x.shape[-1],), self.weight.to(x.dtype), self.variance_epsilon)

        Qwen3RMSNorm.forward = forward
    except Exception as error:
        print(f"It works without the faster norm: {error}", file=sys.stderr)


def main():
    pretend = "--pretend" in sys.argv
    model = Pretended() if pretend else OmniVoice(sys.argv[1], sys.argv[2])
    work, stopped = queue.Queue(), set()

    def listen():
        while True:
            got = read()
            if got is None:
                # It must not keep the graphics card, whatever it is doing.
                os._exit(0)
            if got[0]["op"] == "cancel":
                stopped.add(got[0]["id"])
            else:
                work.put(got[0])

    threading.Thread(target=listen, daemon=True).start()
    send({"op": "ready"})
    while True:
        message = work.get()
        name = message["id"]
        if name in stopped:
            stopped.discard(name)
            continue
        try:
            voice = message.get("voice")
            if message["op"] == "speak":
                audio = model.speak(message["text"], voice)
                if name not in stopped:
                    send({"op": "audio", "id": name, "sampleRate": model.rate}, audio)
            elif message["op"] == "learn" and voice:
                model.learn(voice)
            send({"op": "done", "id": name})
        except Exception as error:
            send({"op": "failed", "id": name, "problem": str(error) or type(error).__name__})
        stopped.discard(name)


try:
    main()
except Exception as error:
    # The last line tells people what is wrong.
    print(f"{error or type(error).__name__}", file=sys.stderr)
    sys.exit(1)
