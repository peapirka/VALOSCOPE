/**
 * 接入国服变换后：盘点解出了哪些数据
 */
import fs from 'node:fs';
import * as mod from '@windowsedd/valo-replay-parser';
const { ValorantReplayReader, ParseMode } = mod;
const cn = (await import('node:module')).createRequire(import.meta.url)('../core/vrf-transform-cn.js');

const file = process.argv[2];
const ValoBase = Object.getPrototypeOf(ValorantReplayReader.prototype);

class C extends ValorantReplayReader {
  moves = [];
  types = new Map();
  strings = new Set();
  receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout) {
    const branch = String(this.replay?.Header?.Branch || '');
    if (!cn.chinaVersionOf(branch) || !cn.supportedChinaVersions.includes(cn.chinaVersionOf(branch))) {
      return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
    }
    const bits = archive.getBitsLeft();
    if (bits <= 0) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
    const raw = this.copyPayload(archive, bits);
    let seed = bits >>> 0;
    const ch = this.channels[bunch.ChIndex];
    if (ch && ch.ActorId != null) seed = (seed ^ Number(ch.ActorId)) >>> 0;
    const t = cn.applyChinaTransform(raw, bits, seed, branch);
    if (!t) return super.receivedReplicatorBunch(bunch, archive, repObject, bHasRepLayout);
    const r2 = this.createReader(t, bits, archive);
    const b2 = Object.create(Object.getPrototypeOf(bunch));
    Object.assign(b2, bunch);
    b2.Archive = r2;
    return ValoBase.receivedReplicatorBunch.call(this, b2, r2, repObject, bHasRepLayout);
  }
  onExportRead(ch, g) {
    if (g) {
      const t = g.constructor?.name || 'Object';
      this.types.set(t, (this.types.get(t) || 0) + 1);
      for (const [k, v] of Object.entries(g)) {
        if (typeof v === 'string' && v.length > 1 && /^[\x20-\x7e]+$/.test(v)) this.strings.add(`${t}.${k}=${v}`);
      }
      if (t.includes('RemoteCharacterUpdates')) {
        const t0 = this.currentFrameTimeSeconds || 0;
        for (const u of g.RemoteCharacterUpdates || []) {
          const st = u.ComponentDataStream;
          if (st && Array.isArray(st.Moves)) {
            for (const m of st.Moves) {
              if (m.Position) this.moves.push({ t: m.Timestamp, x: m.Position.X, y: m.Position.Y, yaw: m.Yaw, pitch: m.Pitch });
            }
          }
        }
      }
    }
    return super.onExportRead(ch, g);
  }
}

const r = new C(null, ParseMode.Full);
r.readReplay(new Uint8Array(fs.readFileSync(file)));

const yaws = r.moves.map((m) => Number(m.yaw) || 0);
const nonZero = yaws.filter((y) => Math.abs(y) > 1e-6).length;
const uniq = new Set(yaws.map((y) => Math.round(y)));
console.log('位置帧:', r.moves.length, '| 非零视角:', nonZero, '| 不同视角值:', uniq.size);
const mn=yaws.reduce((a,b)=>Math.min(a,b),Infinity), mx=yaws.reduce((a,b)=>Math.max(a,b),-Infinity);
console.log('yaw 范围:', mn.toFixed(1), '~', mx.toFixed(1));
const ts = r.moves.map((m) => m.t).filter((x) => typeof x === 'number');
if (ts.length) console.log('时间范围:', ts.reduce((a,b)=>Math.min(a,b),Infinity), '~', ts.reduce((a,b)=>Math.max(a,b),-Infinity), 'ms');
console.log('\n导出对象类型:');
for (const [k, v] of [...r.types.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) console.log('  ', v, k);
console.log('\n可读字符串样例:');
for (const s of [...r.strings].slice(0, 12)) console.log('  ', s.slice(0, 60));
