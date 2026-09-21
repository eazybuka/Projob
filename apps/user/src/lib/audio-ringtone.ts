/**
 * Web Audio API Ringtone & Dial-Tone Synthesizer
 * Provides realistic telephone ringback tone (for caller) and incoming ring chime (for callee).
 * 100% self-contained with zero external audio assets or network dependencies.
 */

class AudioRingtoneManager {
    private ctx: AudioContext | null = null;
    private incomingTimer: ReturnType<typeof setInterval> | null = null;
    private outgoingTimer: ReturnType<typeof setInterval> | null = null;
    private activeOscillators: OscillatorNode[] = [];
    private unlockListenerBound = false;

    private getContext(): AudioContext | null {
        if (typeof window === "undefined") return null;
        try {
            const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
            if (!this.ctx || this.ctx.state === "closed") {
                this.ctx = new AudioCtx();
            }
            if (this.ctx.state === "suspended") {
                this.ctx.resume().catch(() => {});
                this.bindAutoplayUnlock();
            }
            return this.ctx;
        } catch {
            return null;
        }
    }

    private bindAutoplayUnlock(): void {
        if (this.unlockListenerBound || typeof window === "undefined") return;
        this.unlockListenerBound = true;

        const unlock = () => {
            if (this.ctx && this.ctx.state === "suspended") {
                this.ctx.resume().catch(() => {});
            }
            window.removeEventListener("pointerdown", unlock);
            window.removeEventListener("keydown", unlock);
            this.unlockListenerBound = false;
        };

        window.addEventListener("pointerdown", unlock, { once: true, passive: true });
        window.addEventListener("keydown", unlock, { once: true, passive: true });
    }

    /**
     * Play incoming phone ring (melodic dual-bell alternating chime: 853Hz & 960Hz)
     * Cadence: 1.6s ring bursts followed by 2s pause, repeated.
     */
    public playIncomingRingtone(): void {
        this.stopAll();
        const ctx = this.getContext();
        if (!ctx) return;

        // Vibrate mobile device if supported
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            try {
                navigator.vibrate([400, 200, 400, 200, 400]);
            } catch {
                // Ignore vibration failure
            }
        }

        const ringBurst = () => {
            if (!this.ctx || this.ctx.state === "closed") return;
            try {
                if (this.ctx.state === "suspended") {
                    this.ctx.resume().catch(() => {});
                }

                const now = this.ctx.currentTime;
                // Dual tones for classic telephone bell
                const osc1 = this.ctx.createOscillator();
                const osc2 = this.ctx.createOscillator();
                const gain = this.ctx.createGain();

                osc1.type = "sine";
                osc1.frequency.setValueAtTime(853, now);
                // Frequency warble
                osc1.frequency.linearRampToValueAtTime(860, now + 0.4);
                osc1.frequency.linearRampToValueAtTime(853, now + 0.8);
                osc1.frequency.linearRampToValueAtTime(860, now + 1.2);

                osc2.type = "sine";
                osc2.frequency.setValueAtTime(960, now);
                osc2.frequency.linearRampToValueAtTime(967, now + 0.4);
                osc2.frequency.linearRampToValueAtTime(960, now + 0.8);
                osc2.frequency.linearRampToValueAtTime(967, now + 1.2);

                // Attack and decay envelope
                gain.gain.setValueAtTime(0.001, now);
                gain.gain.exponentialRampToValueAtTime(0.25, now + 0.08);
                gain.gain.setValueAtTime(0.25, now + 1.4);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 1.55);

                osc1.connect(gain);
                osc2.connect(gain);
                gain.connect(this.ctx.destination);

                osc1.start(now);
                osc2.start(now);
                osc1.stop(now + 1.6);
                osc2.stop(now + 1.6);

                this.activeOscillators.push(osc1, osc2);

                // Re-trigger subtle vibration pattern on each ring burst
                if (typeof navigator !== "undefined" && "vibrate" in navigator) {
                    try {
                        navigator.vibrate([350, 150, 350]);
                    } catch {
                        // Ignore
                    }
                }
            } catch (err) {
                console.warn("Incoming ringtone playback error:", err);
            }
        };

        // First burst immediately
        ringBurst();
        // Repeat every 3.6 seconds (1.6s burst + 2s silence)
        this.incomingTimer = setInterval(ringBurst, 3600);
    }

    /**
     * Play outgoing ringback tone (standard 440Hz + 480Hz periodic telephone dial tone)
     * Cadence: 1.2s tone pulse followed by 2s pause.
     */
    public playOutgoingRingback(): void {
        this.stopAll();
        const ctx = this.getContext();
        if (!ctx) return;

        const ringbackBurst = () => {
            if (!this.ctx || this.ctx.state === "closed") return;
            try {
                if (this.ctx.state === "suspended") {
                    this.ctx.resume().catch(() => {});
                }

                const now = this.ctx.currentTime;
                const osc1 = this.ctx.createOscillator();
                const osc2 = this.ctx.createOscillator();
                const gain = this.ctx.createGain();

                osc1.type = "sine";
                osc1.frequency.setValueAtTime(440, now); // Standard US/UK ring tone 1
                osc2.type = "sine";
                osc2.frequency.setValueAtTime(480, now); // Standard US/UK ring tone 2

                gain.gain.setValueAtTime(0.001, now);
                gain.gain.exponentialRampToValueAtTime(0.12, now + 0.05);
                gain.gain.setValueAtTime(0.12, now + 1.15);
                gain.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

                osc1.connect(gain);
                osc2.connect(gain);
                gain.connect(this.ctx.destination);

                osc1.start(now);
                osc2.start(now);
                osc1.stop(now + 1.2);
                osc2.stop(now + 1.2);

                this.activeOscillators.push(osc1, osc2);
            } catch (err) {
                console.warn("Ringback tone playback error:", err);
            }
        };

        ringbackBurst();
        this.outgoingTimer = setInterval(ringbackBurst, 3200);
    }

    /**
     * Stop all ringing audio and clear timers
     */
    public stopAll(): void {
        if (this.incomingTimer) {
            clearInterval(this.incomingTimer);
            this.incomingTimer = null;
        }
        if (this.outgoingTimer) {
            clearInterval(this.outgoingTimer);
            this.outgoingTimer = null;
        }

        // Cancel vibration
        if (typeof navigator !== "undefined" && "vibrate" in navigator) {
            try {
                navigator.vibrate(0);
            } catch {
                // Ignore
            }
        }

        for (const osc of this.activeOscillators) {
            try {
                osc.stop();
                osc.disconnect();
            } catch {
                // Ignore if already stopped
            }
        }
        this.activeOscillators = [];
    }
}

export const ringtoneManager = new AudioRingtoneManager();
