class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "0.12.1"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.1/tiger-tla-aarch64-macos.tar.gz"
      sha256 "9a9ecc7c242da1d83a57f98472669aa67b625e2d093f111c7cf388ffe4b01137"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.1/tiger-tla-x86_64-macos.tar.gz"
      sha256 "ac2fd9346c98153dae1d71d16b452cf5b37d5443ed6b406530c04c1dd1fab907"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.1/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "8643a974e02b0f8abdb7486daa10dd967394048d68be95bc7e05a0e0caedcc0d"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.1/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "16ea6566921032b41ac6af5e46d00d4d0eb2683c6c300a215d2f2c89b217a718"
    end
  end

  def install
    if File.exist?("ttla")
      bin.install "ttla"
    else
      bin.install "tiger-tla" => "ttla"
    end
    bin.install_symlink "ttla" => "tiger-tla"
    lib.install "lib/libtiger_tla.a" if File.exist?("lib/libtiger_tla.a")
    lib.install Dir["lib/libtiger_tla*.dylib", "lib/libtiger_tla*.so*"]
    (lib/"pkgconfig").install "lib/pkgconfig/tiger_tla.pc" if File.exist?("lib/pkgconfig/tiger_tla.pc")
    include.install "include/tiger_tla.h" if File.exist?("include/tiger_tla.h")
    include.install "include/tiger_tla.hpp" if File.exist?("include/tiger_tla.hpp")
  end

  test do
    assert_match "tiger-tla", shell_output("#{bin}/ttla --version")
    assert_match "tiger-tla", shell_output("#{bin}/tiger-tla --version")
    (testpath/"Smoke.tla").write <<~TLA
      ---- MODULE Smoke ----
      EXTENDS Naturals
      VARIABLE x
      Init == x = 0
      Next == x < 3 /\\ x' = x + 1
      Inv == x <= 3
      ====
    TLA
    (testpath/"Smoke.cfg").write <<~CFG
      INIT Init
      NEXT Next
      INVARIANT Inv
      CHECK_DEADLOCK FALSE
    CFG
    assert_match "4 distinct states", shell_output("#{bin}/ttla -workers 1 #{testpath}/Smoke.tla")
  end
end
