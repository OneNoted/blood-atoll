#include "station.h"
#include "station.h"
#include <assert.h>
#include <stdio.h>
#include <string.h>

typedef struct {
    FILE *disk;
    uint32_t calls;
    uint32_t fail;
} Bus;

static int read_block(void *source, uint32_t sector, uint8_t *buffer)
{
    Bus *bus = source;
    ++bus->calls;
    if (bus->calls == bus->fail) return 1;
    assert(sector < ATOLL_IMAGE_BYTES / ATOLL_SECTOR_BYTES);
    assert(fseek(bus->disk, sector * ATOLL_SECTOR_BYTES, SEEK_SET) == 0);
    return fread(buffer, 1, ATOLL_SECTOR_BYTES, bus->disk) != ATOLL_SECTOR_BYTES;
}

int main(int argc, char **argv)
{
    assert(argc == 4);
    Bus bus = { .disk = fopen(argv[1], "rb") };
    assert(bus.disk);
    atoll_reader reader = { .fetch = read_block, .context = &bus };
    uint32_t i = atoll_find(argv[2]);
    assert(i != ATOLL_FILE_COUNT);
    assert(atoll_find(NULL) == ATOLL_FILE_COUNT);
    assert(atoll_find("/missing") == ATOLL_FILE_COUNT);
    FILE *src = fopen(argv[3], "rb");
    assert(src);
    const uint32_t size = atoll_files[i].size;
    uint8_t actual[1303], expected[1301];
    assert(atoll_read(&reader, i, 0, actual, UINT32_MAX) == ATOLL_INVALID);
    assert(atoll_read(&reader, i, UINT32_MAX, actual, 1) == ATOLL_INVALID);
    assert(atoll_read(&reader, i, size, NULL, 0) == ATOLL_OK);
    assert(atoll_read(&reader, i, size, actual, 1) == ATOLL_INVALID);
    assert(atoll_read(&reader, ATOLL_FILE_COUNT, 0, NULL, 0) == ATOLL_INVALID);
    assert(atoll_read(NULL, i, 0, NULL, 0) == ATOLL_INVALID);
    assert(bus.calls == 0);
    uint32_t address = UINT32_MAX;
    assert(!atoll_map(i, size, &address) && address == UINT32_MAX);
    assert(!atoll_map(i, 0, NULL));
    for (uint32_t off = 0; off < size;) {
        uint32_t left = size - off;
        uint32_t count = left < sizeof expected ? left : sizeof expected;
        assert(fread(expected, 1, count, src) == count);
        memset(actual, 0x55, sizeof actual);
        assert(atoll_read(&reader, i, off, actual + 1, count) == ATOLL_OK);
        assert(actual[0] == 0x55 && actual[count + 1] == 0x55);
        assert(memcmp(expected, actual + 1, count) == 0);
        off += count;
    }
    assert(fgetc(src) == EOF && !ferror(src));
    if (size >= 514) {
        bus.fail = bus.calls + 2;
        assert(atoll_read(&reader, i, 511, actual, 3) == ATOLL_IO);
        assert(bus.calls == bus.fail);
        assert(atoll_read(&reader, i, 511, actual, 3) == ATOLL_OK);
        assert(fseek(src, 511, SEEK_SET) == 0 && fread(expected, 1, 3, src) == 3);
        assert(memcmp(expected, actual, 3) == 0);
    }
    fclose(src);
    fclose(bus.disk);
    return 0;
}
