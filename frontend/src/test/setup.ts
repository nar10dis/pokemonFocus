// IndexedDB n'existe pas dans Node : fake-indexeddb en fournit une en mémoire,
// remise à zéro pour chaque fichier de test (un processus isolé par fichier).
import "fake-indexeddb/auto"
