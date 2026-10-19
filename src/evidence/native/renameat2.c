#define _GNU_SOURCE
#include <errno.h>
#include <fcntl.h>
#include <string.h>
#include <sys/stat.h>
#include <sys/syscall.h>
#include <unistd.h>

#ifndef RENAME_NOREPLACE
#define RENAME_NOREPLACE (1U << 0)
#endif

static int valid_name(const char *name) {
  return name[0] != '\0' && strcmp(name, ".") != 0 && strcmp(name, "..") != 0
      && strchr(name, '/') == NULL;
}

int main(int argc, char **argv) {
  struct stat parent;
  if (argc != 3 || !valid_name(argv[1]) || !valid_name(argv[2])
      || fstat(3, &parent) != 0 || !S_ISDIR(parent.st_mode)
      || fcntl(3, F_GETFD) < 0) return EINVAL;

  if (syscall(SYS_renameat2, 3, argv[1], 3, argv[2], RENAME_NOREPLACE) == 0) return 0;
  return errno > 0 && errno < 126 ? errno : 125;
}
