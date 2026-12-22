# MIDI-less MIDI for Turbowarp
This is a [TurboWarp](https://turbowarp.org/) extension that allows midi processing without relying on other 3rd party tools

This extension is still WIP! so expect some bugs and a lack of features

## Usage

1. Download the [.js](https://github.com/---/releases/tag/Release) file

2. Open TurboWarp and look for "Custom Extension"

<img width="236" height="198" alt="Screenshot 2026-12-22 145531" src="https://github.com/user-attachments/assets/d8f573b1-9c21-4e2a-8926-dced2409c1a2" />

3. Select "Files" and enable "Run without sandbox" (Dw you can trust me!)

<img width="428" height="377" alt="Screenshot 2026-12-22 164217" src="https://github.com/user-attachments/assets/06a9f648-2b75-47db-86d1-09a9266bead7" />

4. I forgor

## Features

Before anything, this uses Scratch's 1 based index for everything that requires sorting (Keep that in mind!)

**Loading MIDI** | Functionality
--- | ---
open MIDI file | Allows the user to input their own midi file
load MIDI from Base64 | Loads MIDI data from Base 64
clear MIDI data | Clears the currently loaded MIDI data

**MIDI info** | Functionality
--- | ---
total MIDI notes | Gets the total amount
MIDI track count | Gets the total number of tracks
MIDI duration in seconds | Gets the duration in seconds (Relies on initial tempo)
MIDI tempo | Gets the initial tempo
X of note Y | Returns individual note data (Explained on the next table)

**Individual note data** | Return | Interpretation
--- | --- | ---
Start of the note | Seconds or ticks | When a note starts
End of the note | Seconds or ticks | When a note ends
Duration of the note | Seconds or ticks | How long the note lasts
Note number | Number | Where the note falls
Note frequency | Hz | The note's frequency in hz
Note name | String | The note's label
Note velocity | Number | How strong the note is played
Note volume | Percent | How strong the note is played as a percentage
Channel | Number | What channel the note belongs to
Track | Number | What track the note falls in

**Other** | Functionality
--- | ---
All notes as JSON | Gets all notes as JSON (lol)
Active notes at Xs as JSON | Gets all the notes that should be playing at X seconds
First note index starting at or after Xs | Gets the first note that would be played on FIFO order after or exactly at X seconds, returns 0 if empty

## Examples

Here's a very basic midi player I made with the help of Tune Shark V3, an extension that comes with TurboWarp

First we make a sequence that loads and loops through the notes, each note will be added to a queue that waits for each note to be played and stopped

<img width="2634" height="2382" alt="block_12_22_2026-2_15_03 PM" src="https://github.com/user-attachments/assets/e73c5b48-77f3-40c7-84ea-9d60d454036a" />

And then we make a sequence that runs through the queue lists to do the respective action

<img width="1599" height="1583" alt="block_12_22_2026-2_15_48 PM" src="https://github.com/user-attachments/assets/a145e7da-07e5-4ed1-8191-d903a7823c96" />

This only uses [Tune Shark V3](https://github.com/TurboWarp/extensions/blob/master/extensions/SharkPool/Tune-Shark-V3.js), but you can get better and more efficient results by implementing the JSON capabilites of this plugin, and combining them with math extensions so that log2 can be applied directly

I plan on adding MIDI writing and dynamic tempo in the future, so expect a V2 soon!
