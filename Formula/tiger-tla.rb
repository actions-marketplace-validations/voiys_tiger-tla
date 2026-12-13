class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "0.12.0"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.0/tiger-tla-aarch64-macos.tar.gz"
      sha256 "2b1a424973d72295599dac902da81ce980a9b37e2ffacaad671a4605bdc519d8"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.0/tiger-tla-x86_64-macos.tar.gz"
      sha256 "14b8949eeb3502f3e0e84405a9b9819ba9c7df7640b7c913e6aae7e9b682afaf"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.0/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "425766f0fab38708501cabffe73f7a563b5fc0b1d42cf9c535e026c41b05aa1c"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.0/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "2bf70d754c09e899c96f739b213605a5bc00171d8ffa634c08dace74d3059012"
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
