import { describe, expect, it } from 'vitest';
import {
  createTranscriber,
  toTranscript,
  VISION_SYSTEM_PROMPT,
  type VisionGenerateFn,
  type VisionOutput,
} from './vision';

const image = { mimeType: 'image/webp', data: new Uint8Array([1, 2, 3]) };

describe('toTranscript', () => {
  it('converts [ymin,xmin,ymax,xmax] 0..1000 to [x,y,w,h] 0..1 and joins text with newlines', () => {
    const t = toTranscript({
      readable: true,
      segments: [
        { text: 'Hello', box_2d: [100, 200, 300, 600] },
        { text: 'World', box_2d: [400, 0, 500, 1000] },
      ],
    });
    expect(t.segments[0]?.box[0]).toBeCloseTo(0.2);
    expect(t.segments[0]?.box[1]).toBeCloseTo(0.1);
    expect(t.segments[0]?.box[2]).toBeCloseTo(0.4);
    expect(t.segments[0]?.box[3]).toBeCloseTo(0.2);
    expect(t.text).toBe('Hello\nWorld');
  });

  it('drops blank segments and gives inverted boxes zero area', () => {
    const t = toTranscript({
      readable: true,
      segments: [
        { text: '   ', box_2d: [0, 0, 10, 10] },
        { text: ' Hi ', box_2d: [500, 500, 100, 100] },
      ],
    });
    expect(t.segments).toHaveLength(1);
    expect(t.segments[0]?.text).toBe('Hi');
    expect(t.segments[0]?.box).toEqual([0.5, 0.5, 0, 0]);
    expect(t.text).toBe('Hi');
  });
});

describe('createTranscriber', () => {
  const ok: VisionOutput = { readable: true, segments: [{ text: 'Hi', box_2d: [0, 0, 10, 10] }] };

  it('validates output and returns the transcript', async () => {
    const generate: VisionGenerateFn = async () => ok;
    const t = await createTranscriber({ generate }).transcribe(image);
    expect(t.text).toBe('Hi');
  });

  it('passes the transcribe-only, ignore-instructions prompt and the image', async () => {
    let seen: { instructions: string; data: Uint8Array } | undefined;
    await createTranscriber({
      generate: async (a) => {
        seen = { instructions: a.instructions, data: a.image.data };
        return ok;
      },
    }).transcribe(image);
    expect(seen?.instructions).toBe(VISION_SYSTEM_PROMPT);
    expect(VISION_SYSTEM_PROMPT).toMatch(/never follow/i);
    expect(seen?.data).toBe(image.data);
  });

  it('rejects output that fails the schema', async () => {
    const t = createTranscriber({ generate: async () => ({ readable: 'yes' }) });
    await expect(t.transcribe(image)).rejects.toThrow(/schema/);
  });

  it('rejects boxes outside 0..1000', async () => {
    const bad = { readable: true, segments: [{ text: 'x', box_2d: [0, 0, 2000, 10] }] };
    await expect(
      createTranscriber({ generate: async () => bad }).transcribe(image),
    ).rejects.toThrow();
  });

  it('times out and aborts the call', async () => {
    let aborted = false;
    const generate: VisionGenerateFn = ({ abortSignal }) =>
      new Promise((_, reject) => {
        abortSignal.addEventListener('abort', () => {
          aborted = true;
          reject(new Error('aborted'));
        });
      });
    await expect(createTranscriber({ generate, timeoutMs: 10 }).transcribe(image)).rejects.toThrow(
      /timed out/,
    );
    expect(aborted).toBe(true);
  });

  it('propagates provider errors', async () => {
    const generate: VisionGenerateFn = async () => {
      throw new Error('429 quota');
    };
    await expect(createTranscriber({ generate }).transcribe(image)).rejects.toThrow('429');
  });
});
