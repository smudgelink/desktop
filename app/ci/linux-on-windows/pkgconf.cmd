@echo off
rem One X11 library stores the library folder in the program. Give it the Linux folder, never this PC's.
echo "%*" | findstr /c:"--variable=libdir" >nul && (echo /usr/lib/x86_64-linux-gnu& exit /b 0)
"%PKGCONF_REAL%" %*
