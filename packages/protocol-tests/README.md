# Protocol tests

Test cases as JSON, so that clients in every language can be checked against the same rules. The section numbers in the case names refer to [DESIGN.md](../../docs/DESIGN.md).

Every file is a list of cases, except `links.json`, where the list is under `cases`. A case starts from an empty registry, without the standard types. `types` lists the types to register before the case runs.

## types/definitions.json

Registers types in order. Each step has a `define` and one of:

- `status`: `stored`, `unchanged` or `merged`
- `error`: the error code. `paths`, if present, lists the path of every problem, in any order.

`texts` tells what happens if descriptions, labels or icons differ from those that are known: `keep`, which it is if left out, or `replace`. The hub decides it by who is connected (DESIGN 4.5).

`warnings`, if present, lists the path of every option that is ignored, in any order. Texts that are not used have the path `""`.

After the steps, `result` gives the expected types by id, with everything they inherit. Only the keys that are listed need to be compared, at any depth. A key with the value `null` must be absent.

If `anyOrder` is true, run the case once for every possible order of `steps`. The steps then have no `status`, because it depends on the order, but `result` must be the same every time.

## types/values.json

`valid` values must be accepted by `type`, and `invalid` ones refused.

## types/matching.json

`ok` tells whether a link from a port of type `from` to a port of type `to` is allowed.

## types/links.json

Links between objects, including events, calls, call outputs and type variables. For a call or a call output, `expect` has the arguments. All cases use the same `types` and `objects`, which gives the type of each object. A port is written as in the protocol: `object#outs.name`. The steps are:

- `link` with `from`, `to` and `ok`: try to add a link with this name
- `unlink`: remove the link with this name
- `expect`: the type that ports have at this point. Compare all keys except `label`, `description` and `multi`. A variable that is still free is written `"$T"`.

## history.json

What a client that answers for history returns for `query`. An entry is written as a list: `run`, `seq`, `time` and `value`. `entries` is what it has, oldest first.

`periods`, if present, tells when it recorded: the start, and the end or `null` if it still does. A client that does not know this, because it only has what happened while it was running, skips those cases. `now` is the time of the request, and 10000 if it is not given.

The result must be the same with any size of page. The pages are then read with the same query and the `cursor` from the page before, and put together.

## updates.json

`patch` turns `before` into `after`. Applying it must give exactly `after`, and must also work for a client that gets the patch from somebody else. A client that sends changes may send another patch with the same effect, or the whole value.

## frames.json

The header of a frame, which every value of a stream is sent in. `frame` and `data` are bytes, written as hexadecimal digits. Reading `frame` must give the other keys, and writing them must give exactly `frame`. If there is an `error`, reading must fail with this code.

## audio.json

The data of a frame of an `audio` stream, which comes after the header. `data` is bytes, written as hexadecimal digits. Reading it must give the other keys, and writing them must give exactly `data`. If there is an `error`, reading must fail with this code.

## pictures.json

The same for a frame of a `video` stream. `picture` is the bytes of the picture itself. `isStart` tells whether the picture can be shown without the ones before, so that its frame has `start`: always for JPEG, and for H.264 if it has a part of the type IDR (5). Cases with `isOnlyRead` are not written, since the reserved bytes are written as 0.
