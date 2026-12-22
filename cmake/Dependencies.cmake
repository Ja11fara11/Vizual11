include(FetchContent)

set(VIZUAL11_JUCE_DIR "" CACHE PATH "Use this JUCE 8 checkout instead of downloading one")
if(VIZUAL11_JUCE_DIR)
    add_subdirectory("${VIZUAL11_JUCE_DIR}" "${CMAKE_BINARY_DIR}/juce" EXCLUDE_FROM_ALL)
else()
    FetchContent_Declare(JUCE
        GIT_REPOSITORY https://github.com/juce-framework/JUCE.git
        GIT_TAG 8.0.15
        GIT_SHALLOW TRUE
        EXCLUDE_FROM_ALL)
    FetchContent_MakeAvailable(JUCE)
endif()

if(WIN32)
    # JUCE looks for "<dir>/*Microsoft.Web.WebView2*", normally installed through NuGet.
    set(webview2_version 1.0.3485.44)
    set(webview2_root "${CMAKE_BINARY_DIR}/webview2")
    set(webview2_dir "${webview2_root}/Microsoft.Web.WebView2.${webview2_version}")
    if(NOT EXISTS "${webview2_dir}/build/native/include/WebView2.h")
        set(webview2_zip "${CMAKE_BINARY_DIR}/webview2-${webview2_version}.zip")
        file(DOWNLOAD
            "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/${webview2_version}/microsoft.web.webview2.${webview2_version}.nupkg"
            "${webview2_zip}" STATUS status TLS_VERIFY ON)
        list(GET status 0 code)
        if(NOT code EQUAL 0)
            message(FATAL_ERROR "Could not download the WebView2 SDK: ${status}")
        endif()
        file(ARCHIVE_EXTRACT INPUT "${webview2_zip}" DESTINATION "${webview2_dir}")
    endif()
    set(JUCE_WEBVIEW2_PACKAGE_LOCATION "${webview2_root}" CACHE PATH "" FORCE)
endif()
