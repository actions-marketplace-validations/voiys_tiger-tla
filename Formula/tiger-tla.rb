class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "0.13.0"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.13.0/tiger-tla-aarch64-macos.tar.gz"
      sha256 "34371b0242778ce2f9c95e11022fe49cd27f5d52f76f589096e1c03205146b2d"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.13.0/tiger-tla-x86_64-macos.tar.gz"
      sha256 "80138a5319ffb7651c6f0ef44fd25d188b908ad7c3c6d8fe7be7fa52c1937cd7"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.13.0/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "0bca72d297d6002f007d101aeebdeb615a46c7002672cd9c79c1ed1fae07c407"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.13.0/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "c5d06672e9f31a5f7c69380ba7625df5930e3a540d244674d52aec22006fd09e"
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
