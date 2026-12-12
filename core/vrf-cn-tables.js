/**
 * 国服回放负载变换的字节替代表（自动从 ValorantReplayParser-CN 抽取）
 * 来源：Monesy696/ValorantReplayParser-CN，MIT License
 * 三张表均为 0..255 的排列，已校验。
 * 用 base64 存，省体积也避免转义问题。
 */

const B64_8 = 'CmxplsrcWgizgzmg+a30Vg5uTIVkmYLUiFyHNiOaES24xDQYZhNvWeB0IvqmZeLXlU6UsHeeGu7nBaLIMJANm9IZyTpHFRKpKR9TrK9DUq71Tb++40oG1dCjeKfWHHprgdje5Wj7Jn68uujM5HJ/LPzw7ChxYEjvPgOPHvFqjfJGG5yG97R2YooQ/W0LP58vVV/DxpIWJ9NEhA/hgIy3c4lF2zMlUOoEFMUMMkFeeaQdPVtAN8HP/itU651JkfMHFzzaV4vNYfbOcC7/IZOXKn1nq7V8XQBCpdkgUe3dAgnC0fi9u+k1JJhYOKq5qLJ1AcvAY987jscxsaG25ntLTw==';
const B64_32 = 'IWezljE/utPVBisW8bZRp5x7QZWEJRU2pHA1RrBfpsO7hjj2LqKplIMbYjnz0igUnpryyd7MJqHY0HSNaRJxifdYzU23EUgJuWjHfPQgQvVrVHVtqB1qB9fFDqBm2/iZrRAE/4+x75hsKeIBGD03HmVLSm4k2b2Q/hNWkzSqiw1550mS+Y7KQ8vG2gItjA+ywIpHha7g1HfEC1xhfjNXReYv/W+RW5/PPE/jOu3kgAhzcupj+/y4eiOlH4FZUodd+njBtb60o2QcMlPwf9w7dkDsMJdVTAC8iAwF4d8ZfSLCWpvlKlC/GsgDXizRq91E7oLOJ6/r1k4K6Rc+neisYA==';
const B64_64 = 'd7kEL+t9J8lEc5o/NvVl3ffgMC2pmF3eaaOUoF4XBnik9qsDQ8go5WqOHPJwz1MF0w3/p6I6MiVaH0jBt+FuhZlgR7vkisvAG+phZPDC2IvN/a24GbW/DpGBg51F0knpxzG9IL7GZoDRedfm/KFbX9/x0FBnUv57NRP4RrN1jeM+LvTcNCoII+IMCUvuww8kj1RMVTnMHR47InLaKWtBqqYSLJPKnJcKVqh6nrRikj2fOPNAhDey1K92M/oh7/txb5CCURrFdPlZB7oRsazW7ecCrpYQFnxPiBQmvBUBaEorC3+lTuht7E2wXMQAlVi21X5C21cYhmzO2ZuJhzyMYw==';

function toBytes(b64) {
  const bin = typeof atob === 'function'
    ? atob(b64)
    : Buffer.from(b64, 'base64').toString('binary');
  const out = new Uint8Array(256);
  for (let i = 0; i < 256; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const SubstituteTable8 = toBytes(B64_8);
const SubstituteTable32 = toBytes(B64_32);
const SubstituteTable64 = toBytes(B64_64);

const api = { SubstituteTable8, SubstituteTable32, SubstituteTable64 };

if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof window !== 'undefined') window.ValoCnTables = api;
