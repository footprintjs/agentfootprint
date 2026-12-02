"""Read a bounded CI tree receipt without extracting archive paths."""
import io
import json
import stat
import sys
import zipfile

ARCHIVE_LIMIT = 32 * 1024
RECEIPT_LIMIT = 4096


def unique_object(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise ValueError("duplicate receipt property")
    return result


def read_receipt(archive):
    if not 0 < len(archive) <= ARCHIVE_LIMIT:
        raise ValueError("receipt archive size")
    with zipfile.ZipFile(io.BytesIO(archive)) as zipped:
        members = zipped.infolist()
        if len(members) != 1:
            raise ValueError("receipt archive member count")
        member = members[0]
        file_type = stat.S_IFMT(member.external_attr >> 16)
        if (
            member.orig_filename != "tested-tree.json"
            or file_type not in (0, stat.S_IFREG)
            or member.flag_bits & 1
            or not 0 < member.file_size <= RECEIPT_LIMIT
        ):
            raise ValueError("receipt archive member")
        with zipped.open(member) as source:
            body = source.read(RECEIPT_LIMIT + 1)
        if len(body) != member.file_size:
            raise ValueError("receipt body size")
        return json.loads(body, object_pairs_hook=unique_object)


if __name__ == "__main__":
    try:
        receipt = read_receipt(sys.stdin.buffer.read(ARCHIVE_LIMIT + 1))
        print(json.dumps(receipt, allow_nan=False))
    except (ValueError, OSError, RuntimeError, EOFError, zipfile.BadZipFile):
        sys.exit("Invalid tested-tree receipt")
