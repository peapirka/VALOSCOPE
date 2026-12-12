using Replay.Encoding.Archives;
using static Replay.Encoding.PayloadEncryption.ValorantSeededTransformHelpers;

namespace Replay.Encoding.PayloadEncryption.VersionedTransforms;

// Recovered from the framing of a China 13.11 replay.
internal sealed class ValorantSeededTransformChina13_11 : IPayloadTransform
{
    private const uint SeedAddend = 0x801d636cu;
    private const int SeedOffset = 0x6c;
    private const byte TailXor = 0x6c;

    public IReadOnlyCollection<string> SupportedReplayVersions { get; } = ["++Ares-Core+release-china-13.11"];

    public int GetOutputByteCount(int bitCount) => ValorantSeededTransformHelpers.GetOutputByteCount(bitCount);

    public void Apply(FBitArchive input, uint seed, Span<byte> output)
    {
        var bitCount = CopyInputToOutput(input, output);
        Decode(output[..GetOutputByteCount(bitCount)], bitCount, seed);
    }

    public void Apply(FBitArchive input, int bitCount, uint seed, Span<byte> output)
    {
        CopyInputToOutput(input, bitCount, output);
        Decode(output[..GetOutputByteCount(bitCount)], bitCount, seed);
    }

    private static void Decode(Span<byte> output, int bits, uint seed)
    {
        if (bits == 0)
            return;

        var state = seed;
        var streamByte = (byte)seed;
        var a = InitialPrngA(seed, SeedAddend, SeedOffset);
        var b = InitialPrngB(seed);
        var offset = 0;
        while (bits >= 64)
        {
            WriteUInt64(output, offset, Decode64(ReadUInt64(output, offset), state));
            AdvanceTransformState(ref state, ref a, ref b, out streamByte);
            bits -= 64;
            offset += 8;
        }

        if (bits >= 32)
        {
            WriteUInt32(output, offset, Decode32(ReadUInt32(output, offset), state));
            AdvanceTransformState(ref state, ref a, ref b, out streamByte);
            bits -= 32;
            offset += 4;
        }

        while (bits >= 8)
        {
            output[offset] = Decode8(output[offset], state);
            AdvanceTransformState(ref state, ref a, ref b, out streamByte);
            bits -= 8;
            offset++;
        }

        if (bits != 0)
            output[offset] ^= (byte)(((1 << bits) - 1) & (streamByte ^ TailXor));
    }

    private static ulong Decode64(ulong value, uint state)
    {
        unchecked
        {
            // Complement after widening: both XOR masks include the upper half.
            value ^= ~(ulong)RotateRight(state, 8);
            value -= RotateRight(state, 7);
            value = RotateLeft(value, (int)(RotateRight(state, 6) % 63) + 1);
            value += RotateRight(state, 5);
            value = SubstituteBytes(value, SubstituteTable64);
            value -= RotateRight(state, 3);
            value ^= ~(ulong)RotateRight(state, 2);
            return SwapAdjacentBits(value);
        }
    }

    private static uint Decode32(uint value, uint state)
    {
        unchecked
        {
            value ^= RotateLeft(state, 8);
            value -= RotateLeft(state, 7);
            value = RotateLeft(value, (int)(RotateLeft(state, 6) % 31) + 1);
            value += RotateLeft(state, 5);
            value = SubstituteBytes(value, SubstituteTable32);
            value -= RotateLeft(state, 3);
            value ^= RotateLeft(state, 2);
            return SwapAdjacentBits(value);
        }
    }

    private static byte Decode8(byte value, uint state)
    {
        unchecked
        {
            value ^= (byte)(state * 214358881u);
            value -= (byte)(state * 19487171u);
            value = RotateLeft(value, (int)(state * 1771561u % 7) + 1);
            value += (byte)(state * 161051u);
            value = SubstituteTable8[value];
            value -= (byte)(state * 1331u);
            value ^= (byte)(state * 121u);
            return SwapAdjacentBits(value);
        }
    }
}
