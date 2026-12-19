# Models for agents and for speech

An agent needs a model that answers, and to talk with it, MiXion needs models for speech. All can run on your own computer. [GUIDE.md](GUIDE.md) tells how to use them.

## A model for agents

**With Seppia,** which runs on the graphics card:

1. Approve **Seppia** in **Administration**, choose a model from the list, and save. If the model is not there, add its folder under "Folders with models".
2. Open **Chat**, make an agent, and ask something. The first answer comes after 10 to 20 seconds, while the model is loaded.

Seppia starts when somebody asks a question, and stops when it has not been used for 30 minutes. To change that, find it in the Explorer: `on` lets it always run, and `off` keeps the graphics card free.

**With LM Studio, Ollama, OpenRouter or others,** approve **Model servers**. Those on this computer are found by themselves while they run. Others are added with their address, and a key if they need one.

**The model must fit the graphics card,** or it can be more than a hundred times slower. Chat shows the speed, and warns about this. With only the model chosen, Seppia takes all memory that is free. To leave some, set **Context** to fewer tokens.

## Models for speech

1. Approve **Speech on the processor**. It needs no graphics card.
2. Open **Audio**, choose "Models", and press Install.

| Plugin | What it gives |
|---|---|
| Speech on the processor | speech to text, text to speech, and cleaning of voices |
| Pocket by Kyutai | text to speech that begins sooner, also on the processor. It needs a key to copy voices |
| OmniVoice | text to speech on the graphics card, about 9 GB. It may not be used commercially. If you have a Python with it already, give its path in the settings |

The one with the highest priority that is ready is used. Change the order in Audio. Turn OmniVoice off there while a large model for agents is on the same card.

**Voices** are made in Audio, from a recording or a file. **What is said in one go** is chosen there too: with each sentence for itself, the voice begins sooner, and with everything together, it sounds more even.
