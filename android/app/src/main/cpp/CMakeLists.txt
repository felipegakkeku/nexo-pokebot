cmake_minimum_required(VERSION 3.22.1)
project("nexonode")

# libnode.so prebuilt from nodejs-mobile v18.20.4 (downloaded by CI / developer into android/app/libnode).
add_library(node SHARED IMPORTED)
set_target_properties(node PROPERTIES
    IMPORTED_LOCATION ${CMAKE_CURRENT_SOURCE_DIR}/../../../libnode/bin/${ANDROID_ABI}/libnode.so)

add_library(nexonode SHARED native-lib.cpp)
target_include_directories(nexonode PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../../../libnode/include/node)
target_link_options(nexonode PRIVATE -Wl,-z,max-page-size=16384)
target_link_libraries(nexonode node log)
