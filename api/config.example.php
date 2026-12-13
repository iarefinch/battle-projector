<?php
/**
 * Copy to api/config.local.php on the server and adjust. Only the settings you list change;
 * see api/lib/config.php for all of them. config.local.php is never committed or deployed over.
 */
return [
    // Keep the database, sessions and photos outside the web root, e.g. next to it:
    'storage_dir' => '/home/youruser/battle-projector-storage',
];
