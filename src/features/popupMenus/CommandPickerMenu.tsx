import {
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from "@fluentui/react-components";
import {
  Add16Regular,
  Folder16Regular,
  LineHorizontal116Regular,
  Navigation16Regular,
} from "@fluentui/react-icons";
import { useTranslation } from "react-i18next";
import type { Action } from "../../domain/types";
import { COMMAND_CATEGORIES, getCommandCategory } from "../../domain/commandCategories";
import { formatActionName } from "../../shared/displayNames";

const useStyles = makeStyles({
  menuList: {
    width: "max-content",
    maxWidth: "min(420px, calc(100vw - 48px))",
    maxHeight: "260px",
    overflowY: "auto",
    overflowX: "hidden",
  },
});

interface AddMenuItemsGroupProps {
  templates: Action[];
  onAddCommand: (action: Action) => void;
  onAddSubmenu: () => void;
  onAddSeparator: () => void;
}

/**
 * Shared three-way add actions ("Add Command", "Add Submenu", "Add Separator")
 * used inside context menus for both the Root node and nested submenus.
 */
export function AddMenuItemsGroup({
  templates,
  onAddCommand,
  onAddSubmenu,
  onAddSeparator,
}: AddMenuItemsGroupProps) {
  const { t } = useTranslation();
  const styles = useStyles();

  return (
    <>
      <Menu>
        <MenuTrigger disableButtonEnhancement>
          <MenuItem icon={<Add16Regular />}>{t("popupMenus.addCommand")}</MenuItem>
        </MenuTrigger>
        <MenuPopover>
          <MenuList className={styles.menuList}>
            {COMMAND_CATEGORIES.map((category) => {
              const catItems = templates.filter(
                (item) => getCommandCategory(item) === category,
              );
              return (
                <Menu key={category}>
                  <MenuTrigger disableButtonEnhancement>
                    <MenuItem icon={<Navigation16Regular />}>
                      {t(`nav.${category}`)}
                    </MenuItem>
                  </MenuTrigger>
                  <MenuPopover>
                    <MenuList className={styles.menuList}>
                      {catItems.length === 0 ? (
                        <MenuItem disabled>{t("popupMenus.noCommandsInCategory")}</MenuItem>
                      ) : (
                        catItems.map((item) => (
                          <MenuItem key={item.id} onClick={() => onAddCommand(item)}>
                            {formatActionName(t, item)}
                          </MenuItem>
                        ))
                      )}
                    </MenuList>
                  </MenuPopover>
                </Menu>
              );
            })}
          </MenuList>
        </MenuPopover>
      </Menu>
      <MenuItem icon={<Folder16Regular />} onClick={onAddSubmenu}>
        {t("popupMenus.addSubmenu")}
      </MenuItem>
      <MenuItem icon={<LineHorizontal116Regular />} onClick={onAddSeparator}>
        {t("popupMenus.addSeparator")}
      </MenuItem>
    </>
  );
}
