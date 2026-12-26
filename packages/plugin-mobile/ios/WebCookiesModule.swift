import ExpoModulesCore
import WebKit

/// Web views keep cookies of their own on iOS, apart from the app's. React Native clears only the app's.
public class WebCookiesModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RocketflareWebCookies")

    AsyncFunction("clear") { (promise: Promise) in
      WKWebsiteDataStore.default().removeData(
        ofTypes: [WKWebsiteDataTypeCookies], modifiedSince: .distantPast
      ) {
        promise.resolve()
      }
    }
    .runOnQueue(.main)
  }
}
