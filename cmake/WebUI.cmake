# Bundles ui/ with Vite and embeds the result, plus shared/params.json, in the binary.
find_program(NPM_EXECUTABLE NAMES npm.cmd npm REQUIRED)

set(ui_dir "${CMAKE_SOURCE_DIR}/ui")
set(ui_out "${CMAKE_BINARY_DIR}/ui-dist")
set(ui_files "${ui_out}/index.html" "${ui_out}/app.js" "${ui_out}/app.css")
file(GLOB_RECURSE ui_sources CONFIGURE_DEPENDS "${ui_dir}/src/*")

add_custom_command(
    OUTPUT "${ui_dir}/node_modules/.package-lock.json"
    COMMAND "${NPM_EXECUTABLE}" ci --no-audit --no-fund
    DEPENDS "${ui_dir}/package.json" "${ui_dir}/package-lock.json"
    WORKING_DIRECTORY "${ui_dir}"
    COMMENT "Installing UI packages" VERBATIM)

add_custom_command(
    OUTPUT ${ui_files}
    COMMAND "${NPM_EXECUTABLE}" run build -- --outDir "${ui_out}" --emptyOutDir
    DEPENDS ${ui_sources} "${ui_dir}/index.html" "${ui_dir}/vite.config.js"
            "${CMAKE_SOURCE_DIR}/shared/params.json" "${CMAKE_SOURCE_DIR}/assets/mark.svg" "${ui_dir}/node_modules/.package-lock.json"
    WORKING_DIRECTORY "${ui_dir}"
    COMMENT "Bundling the Three.js UI" VERBATIM)

juce_add_binary_data(Vizual11Assets SOURCES ${ui_files} "${CMAKE_SOURCE_DIR}/shared/params.json")
set_target_properties(Vizual11Assets PROPERTIES POSITION_INDEPENDENT_CODE TRUE)
