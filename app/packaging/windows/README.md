# Windows packaging

The NSIS overlay installs for the current user without elevation. Import uses the file picker; no broad filesystem permission is required. The installer and executable use the original `.ico` identity asset.

Release signing is optional for local builds. For distribution, inject `WINDOWS_CERTIFICATE_PATH` and `WINDOWS_CERTIFICATE_PASSWORD` through protected runner secrets and sign the installer after bundling. Do not commit the certificate or password.
