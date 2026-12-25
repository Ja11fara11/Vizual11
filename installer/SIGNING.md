# Getting rid of the warnings

## Windows

"Windows protected your PC" appears for every downloaded program that Microsoft does not know yet. Nothing inside an installer can turn it off, and since 2024 no certificate removes it at once ([Microsoft](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation)). There are two ways out.

### 1. Microsoft Store: no warning at all, free

Microsoft signs Store apps itself. This covers the standalone app. The VST3 plugin still needs the installer.

1. Register as a developer in [Partner Center](https://partner.microsoft.com/dashboard). It checks your identity.
2. Create an app, reserve the name Vizual11, and open *Product identity*.
3. Build the package with the three values shown there:
   `installer/build-store.ps1 -Name … -Publisher "CN=…" -PublisherName …`
4. Upload `installer/output/Vizual11-…-Store.msix`, add screenshots and a description, and submit. For `runFullTrust`, say that it is a desktop audio app that uses audio devices and runs FFmpeg.

### 2. SignPath Foundation: a free signature for the installer

The warning then shows a publisher instead of "Unknown publisher", and it fades as people install signed versions. The publisher shown is SignPath Foundation. They decide which projects to accept.

1. Turn on two-factor sign-in for GitHub.
2. Apply at [signpath.org/apply](https://signpath.org/apply) with the repository, its releases page and the licence, AGPL-3.0.
3. After they accept, add their code signing policy text to the README and website, as their [terms](https://signpath.org/terms) ask.
4. In SignPath, create the project `Vizual11`, the policy `release-signing`, and two artifact configurations: `programs` (`Standalone/Vizual11.exe` and the `Vizual11.vst3` file inside `VST3`) and `installer` (the setup file).
5. In the GitHub settings, add the variable `SIGNPATH_ORGANIZATION_ID` and the secret `SIGNPATH_API_TOKEN`.
6. For each release, run the *signed installer* workflow, approve both requests in SignPath, and publish the file it produces.

A paid certificate, or Azure Artifact Signing where it is offered, gives the same result as option 2.

## Mac

Apple only trusts downloads that it has checked itself ("notarised"), and that needs a membership of the [Apple Developer Program](https://developer.apple.com/programs/), 99 US dollars a year. There is no free way. With a membership:

1. Create the certificates *Developer ID Application* and *Developer ID Installer*.
2. In `installer/build-mac.sh`, sign the three bundles and FFmpeg with the first one, adding `--options runtime --timestamp` and entitlements for the microphone and camera, and give `productbuild` the second one with `--sign`.
3. Send the package to Apple with `xcrun notarytool submit … --wait`, then run `xcrun stapler staple` on it.
