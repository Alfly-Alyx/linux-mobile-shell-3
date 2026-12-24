// Native guest file clipboard and asynchronous copy helpers, GNOME 43+.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

export function parseFileClipboard(text, mime) {
    if (typeof text !== 'string' || text.length > 1048576)
        throw new Error('Le contenu du presse-papiers est trop volumineux.');
    const lines = text.replace(/\r\n/g, '\n').split('\n');
    let operation = 'copy';
    if (mime === 'x-special/gnome-copied-files') {
        operation = lines.shift()?.trim();
        if (!['copy', 'cut'].includes(operation))
            throw new Error('Le presse-papiers ne contient pas une liste de fichiers reconnue.');
    }
    const uris = [...new Set(lines.map(line => line.trim()).filter(line => line && !line.startsWith('#')))];
    if (!uris.length || uris.some(uri => !/^file:\/\//i.test(uri) || /[\u0000-\u001f]/.test(uri)))
        throw new Error('Copiez d’abord des fichiers dans l’application Fichiers.');
    return {uris, operation};
}

function byteLength(text) { return new TextEncoder().encode(text).length; }
export function collisionName(name, index) {
    if (index === 0) return name;
    const dot = name.lastIndexOf('.');
    let stem = dot > 0 ? name.slice(0, dot) : name;
    let extension = dot > 0 ? name.slice(dot) : '';
    const suffix = index === 1 ? ' (copie)' : ` (copie ${index})`;
    if (byteLength(extension) > 80) { stem = name; extension = ''; }
    while (stem && byteLength(stem + suffix + extension) > 255)
        stem = Array.from(stem).slice(0, -1).join('');
    return stem + suffix + extension;
}

function cancelled(cancellable) {
    if (cancellable?.is_cancelled()) throw new Error('Copie annulée.');
}
function exists(error) { return error?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS) ?? false; }
function info(file, cancellable) {
    return new Promise((resolve, reject) => file.query_info_async('standard::name,standard::type',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, cancellable,
        (source, result) => { try { resolve(source.query_info_finish(result)); } catch (error) { reject(error); } }));
}
function mkdir(file, cancellable) {
    return new Promise((resolve, reject) => file.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable,
        (source, result) => { try { source.make_directory_finish(result); resolve(); } catch (error) { reject(error); } }));
}
function copy(source, target, cancellable) {
    return new Promise((resolve, reject) => source.copy_async(target, Gio.FileCopyFlags.NOFOLLOW_SYMLINKS,
        GLib.PRIORITY_DEFAULT, cancellable, null,
        (file, result) => { try { file.copy_finish(result); resolve(); } catch (error) { reject(error); } }));
}
function enumerate(directory, cancellable) {
    return new Promise((resolve, reject) => directory.enumerate_children_async('standard::name,standard::type',
        Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, cancellable,
        (source, result) => { try { resolve(source.enumerate_children_finish(result)); } catch (error) { reject(error); } }));
}
function next(enumerator, cancellable) {
    return new Promise((resolve, reject) => enumerator.next_files_async(64, GLib.PRIORITY_DEFAULT, cancellable,
        (source, result) => { try { resolve(source.next_files_finish(result)); } catch (error) { reject(error); } }));
}
function close(enumerator) {
    return new Promise(resolve => enumerator.close_async(GLib.PRIORITY_DEFAULT, null,
        (source, result) => { try { source.close_finish(result); } catch (_) {} resolve(); }));
}
async function copyTree(source, target, type, cancellable, created = null) {
    cancelled(cancellable);
    if (type !== Gio.FileType.DIRECTORY) {
        if (![Gio.FileType.REGULAR, Gio.FileType.SYMBOLIC_LINK].includes(type))
            throw new Error('Ce type de fichier ne peut pas être copié sur le bureau.');
        await copy(source, target, cancellable);
        return;
    }
    await mkdir(target, cancellable);
    created?.();
    const enumerator = await enumerate(source, cancellable);
    try {
        while (true) {
            cancelled(cancellable);
            const children = await next(enumerator, cancellable);
            if (!children.length) break;
            for (const child of children) {
                const name = child.get_name();
                await copyTree(source.get_child(name), target.get_child(name), child.get_file_type(), cancellable);
            }
        }
    } finally { await close(enumerator); }
}

// Each top-level destination is reserved atomically, without OVERWRITE.
// A cancelled/failed directory may retain already-copied items; originals stay intact.
export async function copyFilesToDirectory(uris, directory, cancellable) {
    cancelled(cancellable);
    try { await mkdir(directory, cancellable); } catch (error) { if (!exists(error)) throw error; }
    const copied = [], errors = [];
    for (const uri of uris) {
        cancelled(cancellable);
        const source = Gio.File.new_for_uri(uri);
        try {
            const sourceInfo = await info(source, cancellable);
            const type = sourceInfo.get_file_type();
            if (type === Gio.FileType.DIRECTORY && (source.equal(directory) || directory.has_prefix(source)))
                throw new Error('Un dossier ne peut pas être copié à l’intérieur de lui-même.');
            const name = source.get_basename();
            if (!name || name === '.' || name === '..') throw new Error('Ce fichier ne possède pas de nom utilisable.');
            let finished = false;
            for (let index = 0; index < 10000; index++) {
                cancelled(cancellable);
                const target = directory.get_child(collisionName(name, index));
                if (!target.get_parent().equal(directory)) throw new Error('Destination de copie invalide.');
                // Probe only selects a candidate. The actual no-overwrite copy/mkdir
                // below still arbitrates a race with another process atomically.
                try { await info(target, cancellable); continue; }
                catch (error) {
                    if (!error?.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.NOT_FOUND)) throw error;
                }
                let targetCreated = false;
                try {
                    await copyTree(source, target, type, cancellable, () => { targetCreated = true; });
                    copied.push(target.get_uri()); finished = true; break;
                } catch (error) {
                    // Retry only if the initial target is taken. If mkdir succeeded
                    // and a child copy failed, keep partial results and report it.
                    if (!targetCreated && exists(error)) continue;
                    throw error;
                }
            }
            if (!finished) throw new Error('Trop de fichiers portent déjà ce nom.');
        } catch (error) {
            cancelled(cancellable);
            errors.push({uri, message: error.message || String(error)});
        }
    }
    return {copied, errors};
}
