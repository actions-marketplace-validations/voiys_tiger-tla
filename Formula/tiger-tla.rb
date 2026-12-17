class TigerTla < Formula
  desc "TLA+ and PlusCal model checker, compatible with TLC"
  homepage "https://github.com/voiys/tiger-tla"
  version "0.14.0"
  license "MIT"

  on_macos do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.14.0/tiger-tla-aarch64-macos.tar.gz"
      sha256 "85f473c1567771b10538c5e8fba36d01fb9356c4b58e03e22f1046d135a6f8bb"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.14.0/tiger-tla-x86_64-macos.tar.gz"
      sha256 "a6146099053bfd6371b2f47693a9c5f38312b761f068535ca0c065e46a41b792"
    end
  end

  on_linux do
    if Hardware::CPU.arm?
      url "https://github.com/voiys/tiger-tla/releases/download/v0.14.0/tiger-tla-aarch64-linux-musl.tar.gz"
      sha256 "8ea50e173416ef2cbaa54d10f79a1d22849792c18b9604eeb19bcfbc250ad4f4"
    else
      url "https://github.com/voiys/tiger-tla/releases/download/v0.14.0/tiger-tla-x86_64-linux-musl.tar.gz"
      sha256 "e9dd1d34052bfa67a961b2d9099ad815b002aaa9083da61128450416a43a8feb"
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
