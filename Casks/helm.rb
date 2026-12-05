cask "helm" do
  version "2.0.0"
  sha256 "c629ae2f89112e8693240a144bcd6c860952905bbfe90527430205fea768f634"

  url "https://github.com/jordanpapaleo/helm/releases/download/v#{version}/Helm_aarch64.dmg"
  name "Helm"
  desc "Personal knowledge management app"
  homepage "https://github.com/jordanpapaleo/helm"

  depends_on macos: :big_sur
  app "Helm.app"
end
