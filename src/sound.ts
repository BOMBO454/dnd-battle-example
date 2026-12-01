const cues = {
  select: [540, 750, 0.07, 0.035],
  move: [330, 510, 0.12, 0.028],
  land: [155, 66, 0.17, 0.09],
  remove: [300, 160, 0.12, 0.045],
  invalid: [200, 125, 0.08, 0.028],
} as const;

export class SceneSound {
  enabled = true;
  private context?: AudioContext;
  private output?: GainNode;

  toggle() {
    this.enabled = !this.enabled;
    if (this.output) this.output.gain.value = this.enabled ? 1 : 0;
    if (this.enabled) this.play('select');
    return this.enabled;
  }

  play(cue: keyof typeof cues) {
    if (!this.enabled || typeof AudioContext === 'undefined') return;
    try {
      if (!this.context) {
        this.context = new AudioContext();
        this.output = this.context.createGain();
        this.output.connect(this.context.destination);
      }
      const context = this.context;
      if (context.state === 'suspended') void context.resume().catch(() => undefined);
      const [start, end, duration, volume] = cues[cue];
      const time = context.currentTime;
      const voice = context.createOscillator();
      const envelope = context.createGain();
      voice.type = cue === 'land' ? 'triangle' : 'sine';
      voice.frequency.setValueAtTime(start, time);
      voice.frequency.exponentialRampToValueAtTime(end, time + duration);
      envelope.gain.setValueAtTime(0.001, time);
      envelope.gain.exponentialRampToValueAtTime(volume, time + 0.012);
      envelope.gain.exponentialRampToValueAtTime(0.001, time + duration);
      voice.connect(envelope);
      envelope.connect(this.output!);
      voice.start(time);
      voice.stop(time + duration);
      voice.onended = () => {
        voice.disconnect();
        envelope.disconnect();
      };
    } catch {
      // The scene stays usable if audio is unavailable.
    }
  }
}
