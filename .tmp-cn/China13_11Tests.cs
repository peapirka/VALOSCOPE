using Replay.Encoding.Archives;
using Replay.Encoding.PayloadEncryption;

namespace Replay.Encoding.Tests.PayloadEncryption;

public class ValorantSeededTransformChina13_11Tests
{
    private const string Branch = "++Ares-Core+release-china-13.11";
    private const string SyntheticInput = "0123456789ABCDEFFEDCBA9876543210112233445566778899AABBCCDDEEFF0031415926";

    // Synthetic vectors calculated independently from the recovered equations.
    [TestCase(0, 2u, "")]
    [TestCase(1, 3u, "00")]
    [TestCase(7, 5u, "68")]
    [TestCase(8, 10u, "BD")]
    [TestCase(9, 11u, "6D00")]
    [TestCase(31, 29u, "6956AF1C")]
    [TestCase(32, 34u, "6F30FDFE")]
    [TestCase(33, 35u, "6CE126C900")]
    [TestCase(57, 47u, "98756A332B010B01")]
    [TestCase(63, 61u, "9A0BDCCAD6920A72")]
    [TestCase(64, 66u, "E0325F39BCD701F4")]
    [TestCase(65, 67u, "71C7B5715833D43301")]
    [TestCase(95, 93u, "3CFD41EC0DAC772CF7C77859")]
    [TestCase(96, 98u, "FCF821E026EF3F3B4811DA28")]
    [TestCase(127, 125u, "F15E7086A482A7B4BBC592F4001A8817")]
    [TestCase(135, 133u, "6EAC2E845AFD4C3D673275AE2863D33D16")]
    [TestCase(271, 0u, "B4465EF1955682A7D24148F59AD49F9868952128A62F865877D54575815B1AD87B13")]
    [TestCase(271, 2147483648u, "15234300B79C73E21C1C387AAFB11268809D2416943156970EA92D42847CF7E8D016")]
    [TestCase(271, 4294967295u, "5AE35E9BF13F3BE0A884C6B5ACA89ECE0995786A862E0E96D885C7F19B0EED971E3C")]
    [TestCase(280, 305419896u, "A7198D8C426C2FBECD2DF3842E006DAFF3815AE924603C766AE409C72020893926B08D")]
    public void Apply_MatchesSyntheticRegressionVector(int bits, uint seed, string expected)
    {
        var transform = PayloadTransformRegistry.CreateDefault().GetRequired(Branch);
        var size = transform.GetOutputByteCount(bits);
        using var explicitInput = new BitArchiveReader(Convert.FromHexString(SyntheticInput), bits);
        using var remainingInput = new BitArchiveReader(Convert.FromHexString(SyntheticInput), bits);
        var explicitOutput = Enumerable.Repeat((byte)0xa5, size + 3).ToArray();
        var remainingOutput = Enumerable.Repeat((byte)0xa5, size + 3).ToArray();

        transform.Apply(explicitInput, bits, seed, explicitOutput);
        transform.Apply(remainingInput, seed, remainingOutput);

        Assert.Multiple(() =>
        {
            Assert.That(Convert.ToHexString(explicitOutput.AsSpan(0, size)), Is.EqualTo(expected));
            Assert.That(remainingOutput, Is.EqualTo(explicitOutput));
            Assert.That(explicitOutput.AsSpan(size).ToArray(), Is.All.EqualTo(0xa5));
            Assert.That(explicitInput.AtEnd && remainingInput.AtEnd, Is.True);
        });
    }

    [TestCase("++Ares-Core+release-13.11")]
    [TestCase("++ares-core+release-china-13.11")]
    public void Registry_DoesNotAliasOtherBranches(string branch)
    {
        Assert.Throws<UnsupportedPayloadTransformVersionException>(() =>
            PayloadTransformRegistry.CreateDefault().GetRequired(branch));
    }
}
