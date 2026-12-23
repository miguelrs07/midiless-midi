// Name: MIDI-less MIDI
// ID: midilessMidi
// Description: Mid midi extension
// By: Hectoliters
// License: MIT
(function (Scratch) {
  "use strict"
  if (!Scratch.extensions.unsandboxed) {
    throw new Error("Unsandbox pretty please!");
  }

  const Notas = ["C","C#","D","D#","E","F","F#","G","G#","A","A#","B"]
  class ByteReader {
    constructor(u) {
      this.u = u
      this.disp = 0
    }
    hop(c = 1) {return this.disp+c <= this.u.length}
    read8() {return this.disp < this.u.length ? this.u[this.disp++] : 0}
    read16() {return (this.read8() << 8) | this.read8()}
    read24() {return (this.read8() << 16) | (this.read8() << 8) | this.read8()}
    read32() {return (((this.read8() << 24) |(this.read8() << 16) |(this.read8() << 8) |this.read8()) >>> 0)}
    readAscii(length) {
      let end = Math.min(this.u.length, this.disp + length)
      let text = String.fromCharCode(...this.u.subarray(this.disp, end))
      this.disp = end
      return text
    }
    readVarInt() {
      let value = 0
      for (let i = 0; i < 4 && this.hop(1); i++) {
        let byte = this.read8()
        value = (value << 7) | (byte & 0x7f) //payuload
        if ((byte & 0x80) === 0) break
      }
      return value
    }
    skip(count) {
      this.disp = Math.min(this.u.length, this.disp + Math.max(0, count))
    }
  }

  function decodeBase64(base64Data) {
    let cleaned = String(base64Data || "").replace(/^data:[^,]*base64,/i, "").replace(/\s+/g, "")
    let bin = atob(cleaned)
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  }

  function parseMidi(currentU8A) {
    let reader = new ByteReader(currentU8A)
    if (reader.readAscii(4) !== "MThd") {
      throw new Error("Fix your MIDI header")
    }
    let headerLength = reader.read32()
    let format = reader.read16()
    let trackCount = reader.read16()
    let division = reader.read16()
    if (headerLength > 6) reader.skip(headerLength-6)

    let TPQ = division || 480
    let rawbpms = []
    let rawNotes = []

    let finishNote = (inited, endTick) => {
      rawNotes.push({
        ...inited,
        endTick: Math.max(inited.startTick, endTick)
      })
    }

    for (let trackIndex = 0; trackIndex < trackCount && reader.hop(8); trackIndex++) {
      let cId = reader.readAscii(4)
      let cLength = reader.read32()
      let cEnd = Math.min(currentU8A.length, reader.disp + cLength)
      if (cId !== "MTrk") {
        reader.disp = cEnd
        continue
      }

      let ctick = 0
      let runningStatus = 0
      let activeNotes = new Map()

      while (reader.disp < cEnd) {
        ctick += reader.readVarInt()
        if (reader.disp >= cEnd) break

        let statusByte = reader.read8()
        if (statusByte < 0x80) {
          if (runningStatus === 0) break
          reader.disp--
          statusByte = runningStatus
        } else {
          runningStatus = statusByte < 0xf0 ? statusByte : 0
        }

        if (statusByte === 0xff) {
          let mtype = reader.read8()
          let mlen = reader.readVarInt()
          let mend = Math.min(cEnd, reader.disp+mlen)
          if (mtype === 0x51 && mlen === 3) {
            let us = reader.read24()
            if (us > 0) rawbpms.push({ tick: ctick, mpb: us })
          } else if (mtype === 0x2f) {
            reader.disp = cEnd
            break
          }
          reader.disp = mend
          continue
        }
        if (statusByte === 0xf0 || statusByte === 0xf7) {
          reader.skip(reader.readVarInt())
          continue
        }
        let eventType = statusByte & 0xf0
        let channel = statusByte & 0x0f

        if (eventType === 0x90 || eventType === 0x80) {
          let noteNum = reader.read8()
          let velocity = reader.read8()
          let noteKey = `${channel}:${noteNum}`

          if (eventType === 0x90 && velocity > 0) {
            if (!activeNotes.has(noteKey)) activeNotes.set(noteKey, [])
            activeNotes.get(noteKey).push({
              noteNum,
              velocity,
              startTick: ctick,
              channel: channel+1,
              track: trackIndex+1
            })
          } else {
            let queue = activeNotes.get(noteKey)
            if (queue && queue.length > 0) finishNote(queue.shift(), ctick)
          }
        } else {
          reader.skip(eventType === 0xc0 || eventType === 0xd0 ? 1 : 2) //hop
        }
      }

      for (let queue of activeNotes.values()) {
        for (let started of queue) finishNote(started, ctick)
      }

      reader.disp = cEnd
    }

    rawbpms.sort((a, b) => a.tick-b.tick)
    let tomap = [{tick: 0, beat: 0, timeSeconds: 0, mpb: 500000, bpm: 120}]
    for (let ev of rawbpms) {
      let last = tomap[tomap.length-1]
      if (ev.tick === last.tick) {
        last.mpb = ev.mpb
        last.bpm = 60000000/ev.mpb
      } else {
        let dtSeconds = (ev.tick - last.tick) * (last.mpb/1e6/TPQ)
        tomap.push({
          tick: ev.tick,
          beat: ev.tick/TPQ,
          timeSeconds: last.timeSeconds+dtSeconds,
          mpb: ev.mpb,
          bpm: 60000000/ev.mpb
        })
      }
    }

    let tickToSeconds = (tick) => {
      let low = 0
      let high = tomap.length-1
      let idx = 0
      while (low <= high) {
        let mid = (low + high) >> 1
        if (tomap[mid].tick <= tick) {
          idx = mid
          low = mid+1
        } else {
          high = mid-1
        }
      }
      let seg = tomap[idx]
      return seg.timeSeconds+((tick-seg.tick)*(seg.mpb/1e6/TPQ))
    }

    let notes = rawNotes.map((note) => {//12
      let startSeconds = tickToSeconds(note.startTick)
      let endSeconds = tickToSeconds(note.endTick)
      let pitchClass = ((note.noteNum%12)+12)%12
      return {
        startSeconds,
        endSeconds,
        durationSeconds: Math.max(0, endSeconds-startSeconds),
        startTicks: note.startTick,
        endTicks: note.endTick,
        durationTicks: Math.max(0, note.endTick-note.startTick),
        noteNum: note.noteNum,
        noteName: `${Notas[pitchClass]}${Math.floor(note.noteNum/12)-1}`,
        frequencyHz: 440*Math.pow(2, (note.noteNum-69)/12),
        velocity: note.velocity,
        volumePercent: (note.velocity/127)*100,
        channel: note.channel,
        track: note.track
      }
    }).sort((a, b) => a.startTicks - b.startTicks || a.track - b.track || a.noteNum - b.noteNum)

    return {
      format,
      trackCount,
      TPQ,
      bpm: tomap[0].bpm,
      tomap,
      durationSeconds: notes.reduce((max, n) => Math.max(max, n.endSeconds), 0),
      notes
    }
  }

  class MidiExtension {
    constructor() {
      this.resetData()
    }
    resetData() {
      //Default stuffx2
      this.midiData = {
        format: 0,
        trackCount: 0,
        TPQ: 480,
        bpm: 120,
        tomap: [{tick: 0, beat: 0, timeSeconds: 0, mpb: 500000, bpm: 120}],
        durationSeconds: 0,
        notes: []
      }
    }

    toInternalIndex(userIndex) {
      let numeric = Math.floor(Number(userIndex))
      if (!Number.isFinite(numeric)) {
        return (-1) //indv
      }
      return numeric-1
    }

    toUserIndex(internalIndex) {
      return internalIndex+1
    }

    findTempoIndexAtTime(timeSeconds) {
      let tomap = this.midiData.tomap
      if (!tomap || tomap.length === 0) return -1

      let low = 0
      let high = tomap.length-1
      let idx = 0
      while (low <= high) {
        let mid = (low + high) >> 1
        if (tomap[mid].timeSeconds <= timeSeconds) {
          idx = mid
          low = mid+1
        } else {
          high = mid-1
        }
      }
      return idx
    }

    getInfo() {
      return {
        id: "midilessMidi",
        name: "MIDI-less MIDI",
        color1: "#ff6262",
        color2: "#ae1b1b",
        color3: "#600101",
        blocks: [
          {blockType: Scratch.BlockType.LABEL, text: "Load MIDI"},
          {
            opcode: "uploadMidiFile",
            blockType: Scratch.BlockType.COMMAND,
            text: "open MIDI file"
          },
          {
            opcode: "loadMidiBase64",
            blockType: Scratch.BlockType.COMMAND,
            text: "load MIDI from base64 [base64Data]",
            arguments: {
              base64Data: {type: Scratch.ArgumentType.STRING, defaultValue: ""}
            }
          },
          {
            opcode: "clearMidi",
            blockType: Scratch.BlockType.COMMAND,
            text: "clear MIDI data"
          },

          {blockType: Scratch.BlockType.LABEL, text: "MIDI Info"},
          {
            opcode: "getNoteCount",
            blockType: Scratch.BlockType.REPORTER,
            text: "total MIDI notes"
          },
          {
            opcode: "getTrackCount",
            blockType: Scratch.BlockType.REPORTER,
            text: "MIDI track count"
          },
          {
            opcode: "getDuration",
            blockType: Scratch.BlockType.REPORTER,
            text: "MIDI duration in seconds"
          },
          {
            opcode: "getbpm",
            blockType: Scratch.BlockType.REPORTER,
            text: "MIDI Tempo"
          },
          {
            opcode: "getbpmAt",
            blockType: Scratch.BlockType.REPORTER,
            text: "MIDI Tempo at [timeSeconds]s",
            arguments: {
              timeSeconds: {type: Scratch.ArgumentType.NUMBER, defaultValue: 0}
            }
          },
          {blockType: Scratch.BlockType.LABEL, text: "Tempo Map"},
          {
            opcode: "getbpmCount",
            blockType: Scratch.BlockType.REPORTER,
            text: "total tempo entries"
          },
          {
            opcode: "getbpmProperty",
            blockType: Scratch.BlockType.REPORTER,
            text: "[propertyName] of tempo [tempoIndex]",
            arguments: {
              propertyName: {
                type: Scratch.ArgumentType.STRING,
                menu: "tempoPropertyMenu",
                defaultValue: "bpm"
              },
              tempoIndex: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1}
            }
          },
          {
            opcode: "getbpmIndex",
            blockType: Scratch.BlockType.REPORTER,
            text: "Tempo index at [timeSeconds]s",
            arguments: {
              timeSeconds: {type: Scratch.ArgumentType.NUMBER, defaultValue: 0}
            }
          },
          {
            opcode: "getbpmJson",
            blockType: Scratch.BlockType.REPORTER,
            text: "Tempo map as JSON"
          },
          {blockType: Scratch.BlockType.LABEL, text: "Note Data"},
          {
            opcode: "getNoteProperty",
            blockType: Scratch.BlockType.REPORTER,
            text: "[propertyName] of note [noteIndex]",
            arguments: {
              propertyName: {
                type: Scratch.ArgumentType.STRING,
                menu: "notePropertyMenu",
                defaultValue: "noteNum"
              },
              noteIndex: {type: Scratch.ArgumentType.NUMBER, defaultValue: 1}
            }
          },
          {
            opcode: "getAllNotesJson",
            blockType: Scratch.BlockType.REPORTER,
            text: "All notes as JSON"
          },

          {blockType: Scratch.BlockType.LABEL, text: "Helpers"},
          {
            opcode: "getActiveNotesAtTime",
            blockType: Scratch.BlockType.REPORTER,
            text: "Active notes at [timeSeconds]s as JSON",
            arguments: {
              timeSeconds: {type: Scratch.ArgumentType.NUMBER, defaultValue: 0}
            }
          },
          {
            opcode: "getNextNoteIndexAfter",
            blockType: Scratch.BlockType.REPORTER,
            text: "First note index starting at or after [timeSeconds]s",
            arguments: {
              timeSeconds: {type: Scratch.ArgumentType.NUMBER, defaultValue: 0}
            }
          }
        ],
        menus: {
          notePropertyMenu: {
            acceptReporters: true,
            items:[
              "startSeconds",
              "endSeconds",
              "durationSeconds",
              "startTicks",
              "endTicks",
              "durationTicks",
              "noteNum",
              "noteName",
              "frequencyHz",
              "velocity",
              "volumePercent",
              "channel",
              "track"
            ]
          },
          
          tempoPropertyMenu: {
            acceptReporters: true,
            items: [
              "bpm",
              "timeSeconds",
              "tick",
              "beat",
              "mpb"
            ]
          }
        }
      }
    }

    uploadMidiFile() {
      if (typeof document === "undefined") {
        console.warn("Undefined?")
        return
      }
      return new Promise((r) => {
        let input = Object.assign(document.createElement("input"),
        {
          type: "file",
          accept: ".mid,.midi,audio/midi,audio/x-midi"
        })

        let finished = false
        let complete = () => {
          if (finished) return
          finished = true
          r()
        }

        input.addEventListener("change", async () => {
          let file = input.files && input.files[0]
          if (file) {
            try {
              this.midiData = parseMidi(new Uint8Array(await file.arrayBuffer()))
            } catch (err) {
              console.error("MIDI fail:", err)
              this.resetData()
            }
          }
          complete()
        })

        input.addEventListener("cancel", complete)
        window.addEventListener("focus", () => setTimeout(complete, 800), {once: true})
        input.click()
      })
    }

    loadMidiBase64(args) {
      try {
        this.midiData = parseMidi(decodeBase64(Scratch.Cast.toString(args.base64Data)))
      } catch (err) {
        console.error("base64Data fail:", err)
        this.resetData()
      }
    }

    clearMidi() {
      this.resetData()
    }

    getNoteCount() {
      return this.midiData.notes.length
    }

    getTrackCount() {
      return this.midiData.trackCount
    }

    getDuration() {
      return this.midiData.durationSeconds
    }

    getbpm() {
      return this.midiData.bpm
    }

    getbpmAt(args) {
      let idx = this.findTempoIndexAtTime(Scratch.Cast.toNumber(args.timeSeconds))
      return idx === -1 ? this.midiData.bpm : this.midiData.tomap[idx].bpm
    }
    getbpmCount() {
      return this.midiData.tomap.length
    }

    getbpmProperty(args) {
      let entry = this.midiData.tomap[this.toInternalIndex(Scratch.Cast.toNumber(args.tempoIndex))]
      let prop = Scratch.Cast.toString(args.propertyName)
      return entry && Object.prototype.hasOwnProperty.call(entry, prop) ? entry[prop] : ""
    }

    getbpmIndex(args) {
      let idx = this.findTempoIndexAtTime(Scratch.Cast.toNumber(args.timeSeconds))
      return idx === -1 ? 0 : this.toUserIndex(idx)
    }

    getbpmJson() {
      return JSON.stringify(this.midiData.tomap)
    }

    getNoteProperty(args) {
      let note = this.midiData.notes[this.toInternalIndex(Scratch.Cast.toNumber(args.noteIndex))]
      let prop = Scratch.Cast.toString(args.propertyName)
      return note && Object.prototype.hasOwnProperty.call(note, prop) ? note[prop] : ""
    }

    getAllNotesJson() {
      return JSON.stringify(this.midiData.notes)
    }

    getActiveNotesAtTime(args) {
      let timeSeconds = Scratch.Cast.toNumber(args.timeSeconds)
      let actives = []

      for (let i = 0; i < this.midiData.notes.length; i++){
        let note = this.midiData.notes[i]
        if (note.startSeconds > timeSeconds) break
        if (note.endSeconds > timeSeconds) actives.push(this.toUserIndex(i))
      }

      return JSON.stringify(actives)
    }

    getNextNoteIndexAfter(args) {
      let timeSeconds = Scratch.Cast.toNumber(args.timeSeconds)
      let notes = this.midiData.notes
      let low = 0
      let high = notes.length - 1
      let result = -1
      while (low <= high){
        let mid = (low + high) >> 1
        if (notes[mid].startSeconds >= timeSeconds){
          result = mid
          high = mid - 1
        } else {
          low = mid + 1
        }
      }
      return result === -1 ? 0 : this.toUserIndex(result)
    }
  }

  Scratch.extensions.register(new MidiExtension())
})(Scratch)
