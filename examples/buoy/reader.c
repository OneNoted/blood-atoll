#include "station.h"
#include <stdio.h>
#include <string.h>

static int fetch(void *source, uint32_t sector, uint8_t *buffer)
{
    const uint8_t *disk = source;
    if (sector >= ATOLL_IMAGE_BYTES / ATOLL_SECTOR_BYTES) return 1;
    memcpy(buffer, disk + sector * ATOLL_SECTOR_BYTES, ATOLL_SECTOR_BYTES);
    return 0;
}

int main(void)
{
    static uint8_t disk[ATOLL_IMAGE_BYTES];
    if (fread(disk, 1, sizeof disk, stdin) != sizeof disk || fgetc(stdin) != EOF || ferror(stdin)) return 1;
    atoll_reader reader = { .fetch = fetch, .context = disk };
    uint32_t file = atoll_find("/START.TXT");
    if (file == ATOLL_FILE_COUNT) return 2;
    uint8_t frame[256];
    uint32_t length = atoll_files[file].size;
    if (length > sizeof frame || atoll_read(&reader, file, 0, frame, length) != ATOLL_OK) return 3;
    return fwrite(frame, 1, length, stdout) == length ? 0 : 4;
}
