class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "0.12.2"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.2/tiger-tla-aarch64-macos.tar.gz"
      sha256 "c47fbeaea7d5a0bcd0730a7cefc2cc05947abe6050c622a54b9b58a07d354f82"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.2/tiger-tla-x86_64-macos.tar.gz"
      sha256 "f918ffb42a8aa0045d9da790f8d15fd5cc323bad0a0434eaaa93f75089153d04"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.2/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "e2d6585fac41e2b5eb9a4955cc7218f79187ac658d624fb91aa5806ac83f2dd8"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.12.2/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "18af0ebf328f1f5ceff64fb358bf5cc681fec25e288826943e97cf83237d079f"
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
